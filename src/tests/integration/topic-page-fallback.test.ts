// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createTopicPageFallback } from "../../page-track-probe/topic-page-fallback.ts";
import { validIdentifierString } from "../../page-track-probe/topic-record-index-helpers.ts";
import type {
  ObservedState,
  ProbedStream,
  SpacePostsState,
} from "../../page-track-probe/types.ts";

function createServices() {
  const observedState: ObservedState = {
    apiTrackTemplate: null,
    genericTopicTemplate: null,
    spaceId: "12",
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
    recordsByKey: new Map(),
  };

  const cachedStreamsById = new Map<string, ProbedStream>();

  const fetchOriginResponseWithBackoff = vi.fn(
    async (_url: string, _init: RequestInit) => ({
      response: new Response(
        '<video src="https://media.example/hls/master.m3u8"></video><track src="https://media.example/en.vtt">',
      ),
      rateLimited: false,
    }),
  );

  const resolveSpacePostPayload = vi.fn(() => ({
    checked: true,
    stream: null,
    linkedUrl: "",
  }));

  const service = createTopicPageFallback({
    observedState,
    spacePostsState,
    cachedStreamsById,
    fetchOriginResponseWithBackoff,
    resolveLinkedVideoHeadless: vi.fn(async () => ({
      stream: null,
      fallbackUrl: "",
      rateLimited: false,
    })),
    probeViaApiTrackEndpoint: vi.fn(async () => ({ ok: true, stream: null })),
    validIdentifierString,
    resolveSpacePostPayload,
  });

  return {
    service,
    observedState,
    spacePostsState,
    cachedStreamsById,
    fetchOriginResponseWithBackoff,
    resolveSpacePostPayload,
  };
}

describe("topic page fallback", () => {
  it("extracts a playlist and subtitles from a page response", async () => {
    const { service } = createServices();

    expect(
      await service.probeViaTopicPageHtml("https://training.example/lesson"),
    ).toMatchObject({
      checked: true,
      stream: {
        mediaUrl: "https://media.example/hls/master.m3u8",
        subtitles: [{ url: "https://media.example/en.vtt" }],
      },
    });
  });

  it("prefers cached streams and exposes linked pages for browser fallback", () => {
    const { service, cachedStreamsById } = createServices();

    const stream: ProbedStream = {
      url: "",
      mediaUrl: "",
      subtitles: [],
      linkedUrls: ["https://training.example/linked"],
    };

    cachedStreamsById.set("post:hello", stream);
    const route = /^\/c\/([^/]+)\/([^/]+)$/.exec("/c/community/hello");

    expect(service.findCachedTopicStream("", route)).toBe(stream);

    expect(service.cachedProbeResult(stream)).toMatchObject({
      checked: false,
      linkedUrl: "https://training.example/linked",
    });

    expect(service.shouldSkipHtmlFallback(true, "1")).toBe(true);
    expect(service.shouldSkipHtmlFallback(false, "1")).toBe(false);
  });

  it("resolves community posts through the matching space API", async () => {
    const { service, fetchOriginResponseWithBackoff, resolveSpacePostPayload } =
      createServices();

    fetchOriginResponseWithBackoff.mockResolvedValue({
      response: Response.json({ id: 3, title: "Post" }),
      rateLimited: false,
    });

    await service.probeViaSpacePostApi(
      "community",
      "hello",
      "3",
      "https://training.example/c/community/hello",
      "Post",
    );

    expect(resolveSpacePostPayload).toHaveBeenCalledWith(
      ["3", "post:hello"],
      { id: 3, title: "Post" },
      "Post",
      "https://training.example/c/community/hello",
      true,
    );

    expect(
      await service.probeViaSpacePostApi("other", "hello", "3", ""),
    ).toBeNull();
  });

  it("marks eligible API topics as checked", async () => {
    const { service } = createServices();

    expect(await service.probeViaApiRouteIfEligible(true, "123")).toMatchObject(
      { checked: true },
    );

    expect(
      await service.probeViaApiRouteIfEligible(true, "invalid"),
    ).toBeNull();
  });
});
