// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSpaceOutlinePublisher } from "../../page-track-probe/space-outline-publisher.ts";
import { isObjectRecord } from "../../page-track-probe/link-extraction.ts";
import { firstStringField } from "../../page-track-probe/subtitle-records.ts";
import { validIdentifierString } from "../../page-track-probe/topic-record-index-helpers.ts";
import type {
  CurrentPageOutlineTopic,
  ObservedState,
  SpacePostsState,
  SpaceSectionOutline,
} from "../../page-track-probe/types.ts";

afterEach(() => {
  history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

describe("space outline publishing", () => {
  it("adds the active lesson and publishes each changed outline once", () => {
    history.replaceState(null, "", "/c/course/sections/one/lessons/second");

    const observedState: ObservedState = {
      apiTrackTemplate: null,
      genericTopicTemplate: null,
      spaceId: "12",
      publishedSpaceOutlineFingerprint: "",
      scannedDomProps: false,
      scannedPerformanceResources: false,
      defaultApiEndpointFailed: false,
    };

    const observedSpaceSectionOutline: { current: SpaceSectionOutline | null } =
      {
        current: {
          title: "Course",
          sectionIds: ["one"],
          topics: [
            {
              id: "first",
              url: new URL(
                "/c/course/sections/one/lessons/first",
                location.origin,
              ).href,
              fileTitle: "1.1 First",
              folderPath: ["Course", "1. Foundations"],
            },
          ],
        },
      };

    const currentPageOutlineTopic: { current: CurrentPageOutlineTopic | null } =
      { current: null };

    const spacePostsState: SpacePostsState = {
      spaceKey: "",
      spaceId: "",
      spaceSlug: "",
      trackTitle: "",
      listUrlTemplate: "",
      headers: {},
      withCredentials: true,
      nextPage: 1,
      hasNextPage: false,
      loadingRemaining: false,
      eligible: false,
      recordsByKey: new Map(),
    };

    const cachedSpaceOutlinesBySlug = new Map<
      string,
      { title: string; topics: readonly unknown[] }
    >();

    const postMessage = vi.spyOn(window, "postMessage");

    const publisher = createSpaceOutlinePublisher({
      observedState,
      observedSpaceSectionOutline,
      currentPageOutlineTopic,
      spacePostsState,
      cachedSpaceOutlinesBySlug,
      validIdentifierString,
      firstStringField,
      isObjectRecord,
    });

    const url = new URL(
      "/internal_api/courses/12/sections/one/lessons/second",
      location.origin,
    );

    publisher.observeCurrentPageOutlineTopic(url, {
      lesson: { id: "second", name: "Second", section_name: "Foundations" },
    });

    expect(cachedSpaceOutlinesBySlug.get("course")?.topics).toHaveLength(2);

    expect(cachedSpaceOutlinesBySlug.get("course")?.topics[1]).toMatchObject({
      fileTitle: "1.2 Second",
    });

    publisher.publishSpaceSectionOutline();
    expect(postMessage).toHaveBeenCalledOnce();
  });

  it("publishes community posts as numbered topics", () => {
    history.replaceState(null, "", "/c/community");

    const observedState: ObservedState = {
      apiTrackTemplate: null,
      genericTopicTemplate: null,
      spaceId: "",
      publishedSpaceOutlineFingerprint: "",
      scannedDomProps: false,
      scannedPerformanceResources: false,
      defaultApiEndpointFailed: false,
    };

    const spacePostsState: SpacePostsState = {
      spaceKey: "",
      spaceId: "12",
      spaceSlug: "community",
      trackTitle: "Community",
      listUrlTemplate: "",
      headers: {},
      withCredentials: true,
      nextPage: 1,
      hasNextPage: false,
      loadingRemaining: false,
      eligible: true,
      recordsByKey: new Map([
        [
          "hello",
          {
            id: "1",
            slug: "hello",
            title: "Hello",
            url: "https://training.example/hello",
          },
        ],
      ]),
    };

    const cache = new Map<
      string,
      { title: string; topics: readonly unknown[] }
    >();

    const publisher = createSpaceOutlinePublisher({
      observedState,
      observedSpaceSectionOutline: { current: null },
      currentPageOutlineTopic: { current: null },
      spacePostsState,
      cachedSpaceOutlinesBySlug: cache,
      validIdentifierString,
      firstStringField,
      isObjectRecord,
    });

    publisher.publishSpacePostsOutline();

    expect(cache.get("community")?.topics[0]).toMatchObject({
      id: "1",
      fileTitle: "1. Hello",
    });
  });
});
