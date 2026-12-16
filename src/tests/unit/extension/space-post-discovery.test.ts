// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSpacePostRecords } from "../../../page-track-probe/space-post-records.ts";
import { createSpacePostPagination } from "../../../page-track-probe/space-post-pagination.ts";
import { validIdentifierString } from "../../../page-track-probe/topic-record-index-helpers.ts";
import type {
  ObservedState,
  SpacePostsState,
} from "../../../page-track-probe/types.ts";

function createServices() {
  history.replaceState(null, "", "/c/community");

  const state: SpacePostsState = {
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

  const observedState: ObservedState = {
    apiTrackTemplate: null,
    genericTopicTemplate: null,
    spaceId: "",
    publishedSpaceOutlineFingerprint: "",
    scannedDomProps: false,
    scannedPerformanceResources: false,
    defaultApiEndpointFailed: false,
  };

  const metadata = {
    id: "12",
    slug: "community",
    title: "Community",
    postType: "event",
    displayView: "cards",
  };

  const resolveSpacePostPayload = vi.fn();
  const publishSpacePostsOutline = vi.fn();
  const getSpaceMetadata = () => metadata;

  const records = createSpacePostRecords({
    state,
    observedState,
    getSpaceMetadata,
    validIdentifierString,
    resolveSpacePostPayload,
    publishSpacePostsOutline,
  });

  return {
    state,
    observedState,
    metadata,
    records,
    getSpaceMetadata,
    resolveSpacePostPayload,
    publishSpacePostsOutline,
  };
}

afterEach(() => history.replaceState(null, "", "/"));

describe("space post discovery", () => {
  it("observes eligible lists, indexes posts and ignores pinned sidebar responses", () => {
    const services = createServices();

    const url = new URL(
      "/internal_api/spaces/12/posts?used_on=cards",
      location.origin,
    );

    const payload = {
      page: 1,
      has_next_page: true,
      records: [
        {
          id: 1,
          slug: "first",
          name: "First",
          video_url: "https://media.example/first.mp4",
        },
        { id: 2, slug: "second", name: "Second" },
      ],
    };

    services.records.observeSpacePostsList(
      new URL(`${url.href}&only_pinned=true`),
      payload,
      {},
      true,
    );

    expect(services.state.recordsByKey.size).toBe(0);

    services.records.observeSpacePostsList(
      url,
      payload,
      { Accept: "application/json" },
      false,
    );

    expect(services.state).toMatchObject({
      eligible: true,
      nextPage: 2,
      hasNextPage: true,
      trackTitle: "Community",
      withCredentials: false,
    });

    expect([...services.state.recordsByKey.keys()]).toEqual([
      "first",
      "second",
    ]);

    expect(services.resolveSpacePostPayload).toHaveBeenCalledOnce();
    expect(services.publishSpacePostsOutline).toHaveBeenCalledOnce();
  });

  it("loads remaining pages and stops when the response has no next page", async () => {
    const services = createServices();

    const fetchOriginResponseWithBackoff = vi.fn(
      async (_url: string, _options: RequestInit) => ({
        response: Response.json({
          records: [{ id: 3, slug: "third", title: "Third" }],
          has_next_page: false,
        }),
        status: 200,
        rateLimited: false,
      }),
    );

    const pagination = createSpacePostPagination({
      state: services.state,
      getSpaceMetadata: services.getSpaceMetadata,
      isRateLimited: () => false,
      resetSpacePostsStateIfNeeded:
        services.records.resetSpacePostsStateIfNeeded,
      ingestSpacePostRecords: services.records.ingestSpacePostRecords,
      publishSpacePostsOutline: services.publishSpacePostsOutline,
      fetchOriginResponseWithBackoff,
    });

    history.replaceState(null, "", "/c/community?pastEvents=true&sort=newest");
    await pagination.loadRemainingSpacePostsPages();
    expect(fetchOriginResponseWithBackoff).toHaveBeenCalledOnce();

    const url = new URL(
      fetchOriginResponseWithBackoff.mock.calls[0]?.[0] ??
        services.state.listUrlTemplate,
    );

    expect(url.searchParams.get("past_events")).toBe("true");
    expect(url.searchParams.get("sort")).toBe("newest");

    expect(services.state.recordsByKey.get("third")).toMatchObject({
      title: "Third",
    });

    expect(services.state.loadingRemaining).toBe(false);
    expect(services.state.hasNextPage).toBe(false);
  });

  it("preserves the next page when the server rate limits requests", async () => {
    const services = createServices();

    const pagination = createSpacePostPagination({
      state: services.state,
      getSpaceMetadata: services.getSpaceMetadata,
      isRateLimited: () => false,
      resetSpacePostsStateIfNeeded:
        services.records.resetSpacePostsStateIfNeeded,
      ingestSpacePostRecords: services.records.ingestSpacePostRecords,
      publishSpacePostsOutline: services.publishSpacePostsOutline,
      fetchOriginResponseWithBackoff: async () => ({
        response: null,
        status: 429,
        rateLimited: true,
      }),
    });

    await pagination.loadRemainingSpacePostsPages();

    expect(services.state).toMatchObject({
      nextPage: 1,
      hasNextPage: true,
      loadingRemaining: false,
    });
  });
});
