// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSpaceOutlineMetadataObserver } from "../../../page-track-probe/space-outline-metadata-observer.ts";
import type {
  ObservedState,
  SpaceMetadata,
  SpaceSectionOutline,
} from "../../../page-track-probe/types.ts";
import type { TopicCompanionDocuments } from "../../../lib/materials/topic-assets.ts";

function createObserver() {
  const observedState: ObservedState = {
    apiTrackTemplate: null,
    genericTopicTemplate: null,
    spaceId: "",
    publishedSpaceOutlineFingerprint: "",
    scannedDomProps: false,
    scannedPerformanceResources: false,
    defaultApiEndpointFailed: false,
  };

  const observedSpaceMetadata = { current: null as SpaceMetadata | null };

  const observedSpaceSectionOutline = {
    current: null as SpaceSectionOutline | null,
  };

  const cachedFileAttachmentsByTopicId = new Map<
    string,
    TopicCompanionDocuments
  >();

  const cachedTopicDocumentsByTopicId = new Map<
    string,
    TopicCompanionDocuments
  >();

  const dependencies = {
    observedState,
    observedSpaceMetadata,
    observedSpaceSectionOutline,
    cachedFileAttachmentsByTopicId,
    cachedTopicDocumentsByTopicId,
    validIdentifierString: (value: unknown) =>
      typeof value === "number" ? String(value) : "",
    buildSpaceSectionOutlineTopics: vi.fn(() => []),
    publishSpaceSectionOutline: vi.fn(),
    observeCurrentPageOutlineTopic: vi.fn(),
    observeSpacePostsList: vi.fn(),
    emitPageTopicDocuments: vi.fn(),
  };

  return {
    ...dependencies,
    observer: createSpaceOutlineMetadataObserver(dependencies),
  };
}

afterEach(() => history.replaceState(null, "", "/"));

describe("space metadata observation", () => {
  it("publishes sections only for the current space", () => {
    history.replaceState(null, "", "/c/course");
    const services = createObserver();

    const payload = {
      id: 42,
      slug: "course",
      name: "Course",
      course_sections: [{ id: 1 }, { id: 2 }],
    };

    services.observer.observeSpaceAndFilesMetadata(
      null,
      { ...payload, slug: "other" },
      "",
      {},
      false,
    );

    expect(services.publishSpaceSectionOutline).not.toHaveBeenCalled();

    services.observer.observeSpaceAndFilesMetadata(
      null,
      payload,
      "",
      {},
      false,
    );

    expect(services.observedState.spaceId).toBe("42");
    expect(services.observedSpaceMetadata.current?.slug).toBe("course");

    expect(services.observedSpaceSectionOutline.current?.sectionIds).toEqual([
      "1",
      "2",
    ]);

    expect(services.publishSpaceSectionOutline).toHaveBeenCalledOnce();
  });

  it("tracks the course ID from API routes and ignores unrelated responses", () => {
    const services = createObserver();

    services.observer.observeSpaceAndFilesMetadata(
      new URL(
        "https://course.example/internal_api/courses/42/lessons/12/files",
      ),
      {},
      "12",
      {},
      true,
    );

    expect(services.observedState.spaceId).toBe("42");
    expect(services.emitPageTopicDocuments).not.toHaveBeenCalled();
    expect(services.observeSpacePostsList).toHaveBeenCalledOnce();
  });
});

it("caches files for other topics and emits documents for the active topic", () => {
  const services = createObserver();

  const url = new URL(
    "https://course.example/internal_api/courses/42/lessons/12/files",
  );

  const payload = {
    records: [
      {
        filename: "guide.pdf",
        content_type: "application/pdf",
        url: "https://files.example/guide.pdf",
      },
    ],
  };

  services.observer.observeSpaceAndFilesMetadata(url, payload, "13", {}, true);

  expect(services.cachedFileAttachmentsByTopicId.get("12")?.pdfs).toHaveLength(
    1,
  );

  expect(services.emitPageTopicDocuments).not.toHaveBeenCalled();
  services.observer.observeSpaceAndFilesMetadata(url, payload, "12", {}, true);
  expect(services.emitPageTopicDocuments).toHaveBeenCalledOnce();
});
