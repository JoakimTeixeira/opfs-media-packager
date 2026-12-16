import {
  extractLinkedUrlsFromText,
  cleanCandidateUrl,
  decodeHtmlEntities,
  isSafeHttpsUrl,
  isObjectRecord,
  scoreManifestUrl,
  tryParseJson,
} from "./link-extraction.ts";
import { m3u8Pattern, subtitlePattern } from "./media-extraction.ts";
import { isStoryboardSubtitleUrl } from "../lib/subtitles/subtitle-tracks.ts";

import type {
  HeadlessProbeResult,
  LinkedVideoResolution,
  ObservedState,
  ProbedStream,
  SpacePostsState,
} from "./types.ts";

interface TopicPageFallbackDependencies {
  readonly observedState: ObservedState;
  readonly spacePostsState: SpacePostsState;
  readonly cachedStreamsById: Map<string, ProbedStream>;
  readonly fetchOriginResponseWithBackoff: (
    targetUrl: string,
    init: RequestInit,
  ) => Promise<{
    readonly response: Response | null;
    readonly rateLimited: boolean;
  }>;
  readonly resolveLinkedVideoHeadless: (
    urls: readonly string[],
  ) => Promise<LinkedVideoResolution>;
  readonly probeViaApiTrackEndpoint: (topicId: string) => Promise<{
    readonly rateLimited?: boolean;
    readonly ok: boolean;
    readonly stream: ProbedStream | null;
  }>;
  readonly validIdentifierString: (rawValue: unknown) => string;
  readonly resolveSpacePostPayload: (
    cacheKeys: readonly string[],
    payload: unknown,
    title: string,
    pageUrl: string,
    includeEmptyResult: boolean,
  ) => HeadlessProbeResult | null;
}

function shouldSkipTopicHtmlFallback(
  observedState: ObservedState,
  isApiTrack: boolean,
  topicId: string,
): boolean {
  return isApiTrack || Boolean(observedState.genericTopicTemplate && topicId);
}

export function createTopicPageFallback({
  observedState,
  spacePostsState,
  cachedStreamsById,
  fetchOriginResponseWithBackoff,
  resolveLinkedVideoHeadless,
  probeViaApiTrackEndpoint,
  validIdentifierString,
  resolveSpacePostPayload,
}: TopicPageFallbackDependencies) {
  const RATE_LIMITED_PROBE_RESULT: HeadlessProbeResult = Object.freeze({
    checked: false,
    stream: null,
    linkedUrl: "",
    rateLimited: true,
  });

  function toLinkedProbeResult<T extends HeadlessProbeResult | null>(
    linked: LinkedVideoResolution,
    fallback: T,
  ): HeadlessProbeResult | T {
    if (linked.rateLimited) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    if (linked.stream) {
      return Object.freeze({
        checked: true,
        stream: linked.stream,
        linkedUrl: "",
      });
    }

    if (linked.fallbackUrl) {
      return Object.freeze({
        checked: false,
        stream: null,
        linkedUrl: linked.fallbackUrl,
      });
    }

    return fallback;
  }

  async function probeViaTopicPageHtml(
    candidatePageUrl: string,
  ): Promise<HeadlessProbeResult | null> {
    if (!candidatePageUrl) {
      return null;
    }

    const outcome = await fetchOriginResponseWithBackoff(candidatePageUrl, {
      cache: "no-store",
      credentials: "include",
    });

    if (outcome.rateLimited) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    if (!outcome.response) {
      return null;
    }

    try {
      const rawHtml = await outcome.response.text();
      const html = decodeHtmlEntities(rawHtml);

      const manifests = [...html.matchAll(m3u8Pattern)]
        .map((match) => cleanCandidateUrl(match[0]))
        .filter(isSafeHttpsUrl)
        .sort(
          (left, right) => scoreManifestUrl(right) - scoreManifestUrl(left),
        );

      if (manifests.length) {
        const subtitles = [...html.matchAll(subtitlePattern)]
          .map((match) => cleanCandidateUrl(match[0]))
          .filter((url) => isSafeHttpsUrl(url) && !isStoryboardSubtitleUrl(url))
          .slice(0, 10)
          .map((url) => Object.freeze({ url, language: "", label: "" }));

        return Object.freeze({
          checked: true,
          stream: Object.freeze({
            url: "",
            mediaUrl: manifests[0],
            subtitles: Object.freeze(subtitles),
          }),
          linkedUrl: "",
        });
      }

      const linkedUrls = extractLinkedUrlsFromText(html, candidatePageUrl);

      if (!linkedUrls.length) {
        return null;
      }

      const linked = await resolveLinkedVideoHeadless(linkedUrls);

      return toLinkedProbeResult(linked, null);
    } catch {
      return null;
    }
  }

  const shouldSkipHtmlFallback = shouldSkipTopicHtmlFallback.bind(
    null,
    observedState,
  );

  function cachedProbeResult(cached: ProbedStream): HeadlessProbeResult {
    if (cached.linkedUrls?.length) {
      return Object.freeze({
        checked: false,
        stream: cached,
        linkedUrl: cached.linkedUrls[0],
        linkedUrls: cached.linkedUrls,
      });
    }

    return Object.freeze({
      checked: true,
      stream: hasCachedStreamContent(cached) ? cached : null,
      linkedUrl: "",
    });
  }

  async function probeViaSpacePostApi(
    spaceSlug: string,
    rawPostSlug: string,
    topicId: string,
    fallbackPageUrl: string,
    topicTitle = "",
  ): Promise<HeadlessProbeResult | null> {
    const spaceId = observedState.spaceId || spacePostsState.spaceId;

    if (
      !spaceId ||
      (spacePostsState.spaceSlug &&
        spacePostsState.spaceSlug.toLowerCase() !== spaceSlug.toLowerCase())
    ) {
      return null;
    }

    const postUrl = new URL(
      `/internal_api/spaces/${encodeURIComponent(spaceId)}/posts/${encodeURIComponent(rawPostSlug)}`,
      location.origin,
    ).href;

    const outcome = await fetchOriginResponseWithBackoff(postUrl, {
      cache: "no-store",
      credentials: spacePostsState.withCredentials ? "include" : "omit",
      headers: spacePostsState.headers,
    });

    if (outcome.rateLimited) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    if (!outcome.response) {
      return null;
    }

    const parsed = tryParseJson(await outcome.response.text().catch(() => ""));

    if (!parsed) {
      return null;
    }

    const postId =
      topicId ||
      (isObjectRecord(parsed) ? validIdentifierString(parsed.id) : "");

    const slugKey = `post:${decodeURIComponent(rawPostSlug).toLowerCase()}`;

    return resolveSpacePostPayload(
      [postId, slugKey],
      parsed,
      topicTitle,
      fallbackPageUrl,
      true,
    );
  }

  function findCachedTopicStream(
    topicId: string,
    itemPostRoute: RegExpExecArray | null,
  ): ProbedStream | undefined {
    if (topicId && cachedStreamsById.has(topicId)) {
      return cachedStreamsById.get(topicId);
    }

    if (!itemPostRoute?.[2]) {
      return undefined;
    }

    return cachedStreamsById.get(
      `post:${decodeURIComponent(itemPostRoute[2]).toLowerCase()}`,
    );
  }

  async function probeViaApiRouteIfEligible(
    isApiTrack: boolean,
    topicId: string,
  ): Promise<HeadlessProbeResult | null> {
    if (!isApiTrack || !/^\d+$/.test(topicId)) {
      return null;
    }

    const apiResult = await probeViaApiTrackEndpoint(topicId);

    if (apiResult.rateLimited) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    if (apiResult.ok) {
      return Object.freeze({
        checked: true,
        stream: apiResult.stream,
        linkedUrl: "",
        rateLimited: false,
      });
    }

    return null;
  }

  /**
   * Resolves one topic's stream headlessly using cached data, observed track
   * API templates, or same-origin HTML fetch.
   */

  return Object.freeze({
    toLinkedProbeResult,
    probeViaTopicPageHtml,
    shouldSkipHtmlFallback,
    cachedProbeResult,
    probeViaSpacePostApi,
    findCachedTopicStream,
    probeViaApiRouteIfEligible,
  });
}

function hasCachedStreamContent(cached: ProbedStream): boolean {
  return Boolean(
    cached.url || cached.mediaUrl || cached.embedUrl || cached.documents,
  );
}
