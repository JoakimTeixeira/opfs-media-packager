// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import { createPagePayloadObserver } from "../../../page-track-probe/page-payload-observer.ts";
import type { ObservedState } from "../../../page-track-probe/types.ts";

describe("page payload observation", () => {
  test("should cache valid API track envelopes for the active topic", async () => {
    history.replaceState(
      null,
      "",
      "/c/course-a/sections/section-a/lessons/topic-a",
    );

    const observedState: ObservedState = {
      apiTrackTemplate: null,
      genericTopicTemplate: null,
      spaceId: "",
      publishedSpaceOutlineFingerprint: "",
      scannedDomProps: false,
      scannedPerformanceResources: false,
      defaultApiEndpointFailed: false,
    };

    const stream = {
      url: "https://media.example.test/master.m3u8",
      mediaUrl: "",
      subtitles: [],
    };

    const emitCurrentTrackStream = vi.fn();

    const decodeApiTrackEnvelope = vi.fn().mockResolvedValue({
      validEnvelope: true,
      stream,
    });

    const observer = createPagePayloadObserver({
      observedState,
      cachedFileAttachmentsByTopicId: new Map(),
      cachedTopicDocumentsByTopicId: new Map(),
      knownTopicsById: new Map(),
      extractTopicsFromJson: vi.fn(),
      cacheExtractedStream: vi.fn(() => stream),
      collectSupplementaryLinkedPostUrls: vi.fn(() => []),
      observeSpaceAndFilesMetadata: vi.fn(),
      observeCurrentSpacePostDetail: vi.fn(),
      emitObservedMediaTracks: vi.fn(),
      decodeApiTrackEnvelope,
      emitPageTopicDocuments: vi.fn(),
      emitCurrentTrackStream,
    });

    observer.inspectGenericJsonResponse(
      "https://academy.example.test/internal_api/lessons/topic-a",
      '{"content":"encoded-track-envelope"}',
      { "x-request-source": "page-track-probe-test" },
    );

    await vi.waitFor(() => {
      expect(observedState.apiTrackTemplate).toEqual({
        url: "https://academy.example.test/internal_api/lessons/topic-a",
        headers: { "x-request-source": "page-track-probe-test" },
        withCredentials: true,
        topicIdToken: "topic-a",
      });
    });

    expect(decodeApiTrackEnvelope).toHaveBeenCalledWith(
      '{"content":"encoded-track-envelope"}',
      "topic-a",
    );

    expect(emitCurrentTrackStream).toHaveBeenCalledWith(stream);
  });
});

describe("page payload observation", () => {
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

    const dependencies = {
      observedState,
      cachedFileAttachmentsByTopicId: new Map(),
      cachedTopicDocumentsByTopicId: new Map(),
      knownTopicsById: new Map(),
      extractTopicsFromJson: vi.fn(),
      cacheExtractedStream: vi.fn(),
      collectSupplementaryLinkedPostUrls: vi.fn(() => []),
      observeSpaceAndFilesMetadata: vi.fn(),
      observeCurrentSpacePostDetail: vi.fn(),
      emitObservedMediaTracks: vi.fn(),
      decodeApiTrackEnvelope: vi
        .fn()
        .mockResolvedValue({ validEnvelope: false, stream: null }),
      emitPageTopicDocuments: vi.fn(),
      emitCurrentTrackStream: vi.fn(),
    };

    return {
      ...dependencies,
      observer: createPagePayloadObserver(
        dependencies as unknown as Parameters<
          typeof createPagePayloadObserver
        >[0],
      ),
    };
  }

  test("ignores invalid responses and metadata for another topic", () => {
    history.replaceState(
      null,
      "",
      "/c/course/sections/section/lessons/current",
    );

    const services = createObserver();

    for (const body of ["", "not JSON", "{invalid", "null"]) {
      services.observer.inspectGenericJsonResponse(
        "/internal_api/lessons/current",
        body,
        {},
      );
    }

    expect(services.extractTopicsFromJson).not.toHaveBeenCalled();

    services.observer.inspectGenericJsonResponse(
      "/internal_api/lessons/other",
      '{"rich_text_body":"Notes"}',
      {},
    );

    expect(services.observeSpaceAndFilesMetadata).toHaveBeenCalledOnce();
    expect(services.observedState.genericTopicTemplate).toBeNull();
  });

  test("caches media and request metadata for the active topic", () => {
    history.replaceState(
      null,
      "",
      "/c/course/sections/section/lessons/current",
    );

    const services = createObserver();

    services.observer.inspectGenericJsonResponse(
      "/internal_api/sections/section/lessons/current",
      '{"video_url":"https://media.example/video.mp4"}',
      { accept: "application/json" },
      false,
    );

    expect(services.observedState.genericTopicTemplate).toMatchObject({
      topicId: "current",
      sectionId: "section",
      withCredentials: false,
      headers: { accept: "application/json" },
    });

    expect(services.cacheExtractedStream).toHaveBeenCalledOnce();
  });

  test("publishes documents for a generic topic and ignores invalid envelopes", async () => {
    history.replaceState(
      null,
      "",
      "/c/course/sections/section/lessons/current",
    );

    const services = createObserver();

    services.observer.inspectGenericJsonResponse(
      "/internal_api/lessons/current",
      '{"rich_text_body":"<p>Lesson notes</p>"}',
      {},
    );

    expect(services.observedState.genericTopicTemplate).toMatchObject({
      topicId: "current",
      sectionId: "",
    });

    services.observer.inspectGenericJsonResponse(
      "/internal_api/lessons/current",
      '{"content":"invalid"}',
      {},
    );

    await Promise.resolve();
    expect(services.observedState.apiTrackTemplate).toBeNull();
  });
});
