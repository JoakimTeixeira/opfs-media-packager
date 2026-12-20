import type {
  HeadlessProbeResult,
  KnownTopicEntry,
  ProbeTopicInput,
  ProbedStream,
  SupplementaryLinksResolution,
} from "./types.ts";
import { tryParseUrl } from "./link-extraction.ts";

const TOPIC_ROUTE_CAPTURE_INDEX = 3;

interface HeadlessTopicProbeDependencies {
  readonly scanDomPropsOnce: () => void;
  readonly resolveTopicId: (
    item: ProbeTopicInput,
    currentTopicId: string,
  ) => string;
  readonly lookupKnownTopic: (
    title: string,
    sectionTitle?: string,
  ) => KnownTopicEntry | undefined;
  readonly knownTopicsById: Map<string, KnownTopicEntry>;
  readonly findCachedTopicStream: (
    topicId: string,
    itemPostRoute: RegExpExecArray | null,
  ) => ProbedStream | undefined;
  readonly cachedProbeResult: (cached: ProbedStream) => HeadlessProbeResult;
  readonly cachedStreamsById?: Map<string, ProbedStream>;
  readonly resolveSupplementaryLinksHeadless?: (
    urls: readonly string[],
  ) => Promise<SupplementaryLinksResolution>;
  readonly isRateLimited: () => boolean;
  readonly probeViaApiRouteIfEligible: (
    isApiTrack: boolean,
    topicId: string,
  ) => Promise<HeadlessProbeResult | null>;
  readonly resolveCandidatePageUrl: (
    item: Pick<ProbeTopicInput, "url">,
    route: RegExpExecArray | null,
    topicId: string,
    sectionId: string,
  ) => string;
  readonly probeViaSpacePostApi: (
    spaceSlug: string,
    rawPostSlug: string,
    topicId: string,
    fallbackPageUrl: string,
    topicTitle?: string,
  ) => Promise<HeadlessProbeResult | null>;
  readonly probeViaGenericTopicApi: (
    topicId: string,
    sectionId: string,
    fallbackPageUrl: string,
    topicTitle?: string,
  ) => Promise<HeadlessProbeResult | null>;
  readonly shouldSkipHtmlFallback: (
    isApiTrack: boolean,
    topicId: string,
  ) => boolean;
  readonly probeViaTopicPageHtml: (
    candidatePageUrl: string,
  ) => Promise<HeadlessProbeResult | null>;
}

interface HeadlessTopicProbeContext {
  readonly item: ProbeTopicInput;
  readonly route: RegExpExecArray | null;
  readonly itemPostRoute: RegExpExecArray | null;
  readonly topicId: string;
  readonly sectionId: string;
  readonly isApiTrack: boolean;
}

export function createHeadlessTopicProbe(
  dependencies: HeadlessTopicProbeDependencies,
) {
  const {
    scanDomPropsOnce,
    resolveTopicId,
    lookupKnownTopic,
    knownTopicsById,
    findCachedTopicStream,
    cachedProbeResult,
    cachedStreamsById,
    resolveSupplementaryLinksHeadless,
    isRateLimited,
    probeViaApiRouteIfEligible,
    resolveCandidatePageUrl,
    probeViaSpacePostApi,
    probeViaGenericTopicApi,
    shouldSkipHtmlFallback,
    probeViaTopicPageHtml,
  } = dependencies;

  const sidebarRoutePath =
    /^\/c\/([^/]+)\/sections\/([^/]+)\/lessons\/([^/]+)/i;

  const spacePostRoutePath = /^\/c\/([^/]+)\/(?!sections\/?$)([^/]+)\/?$/i;

  const RATE_LIMITED_PROBE_RESULT: HeadlessProbeResult = Object.freeze({
    checked: false,
    stream: null,
    linkedUrl: "",
    rateLimited: true,
  });

  function resolveTopicProbeContext(
    item: ProbeTopicInput,
  ): HeadlessTopicProbeContext {
    const route = sidebarRoutePath.exec(location.pathname);
    const itemParsedUrl = tryParseUrl(item.url);

    const itemRoute = itemParsedUrl
      ? sidebarRoutePath.exec(itemParsedUrl.pathname)
      : null;

    const itemPostRoute = itemParsedUrl
      ? spacePostRoutePath.exec(itemParsedUrl.pathname)
      : null;

    const topicId = resolveTopicId(
      item,
      route?.[TOPIC_ROUTE_CAPTURE_INDEX] || "",
    );

    const knownByTitle = lookupKnownTopic(item.title, item.sectionTitle);
    const knownById = topicId ? knownTopicsById.get(topicId) : null;

    const sectionId =
      [
        knownById?.sectionId,
        knownByTitle?.sectionId,
        itemRoute?.[2],
        route?.[2],
      ].find(Boolean) || "";

    return {
      item,
      route,
      itemPostRoute,
      topicId,
      sectionId,
      isApiTrack: /\/courses\//i.test(location.pathname),
    };
  }

  async function probeTopicFallbackRoutes(
    context: HeadlessTopicProbeContext,
  ): Promise<HeadlessProbeResult> {
    const { item, route, itemPostRoute, topicId, sectionId, isApiTrack } =
      context;

    const fallbackPageUrl =
      resolveCandidatePageUrl(item, route, topicId, sectionId) ||
      item.url ||
      location.href;

    if (itemPostRoute) {
      const viaSpacePost = await probeViaSpacePostApi(
        itemPostRoute[1],
        itemPostRoute[2],
        topicId,
        fallbackPageUrl,
        item.title,
      );

      if (viaSpacePost) {
        return viaSpacePost;
      }
    }

    const viaGeneric = await probeViaGenericTopicApi(
      topicId,
      sectionId,
      fallbackPageUrl,
      item.title,
    );

    if (viaGeneric) {
      return viaGeneric;
    }

    // Client-rendered SPAs with an active topic API template never embed HLS
    // URLs in shell HTML; skipping HTML fetches avoids doubling origin requests
    // under rate limits.
    if (shouldSkipHtmlFallback(isApiTrack, topicId)) {
      return Object.freeze({
        checked: false,
        stream: null,
        linkedUrl: "",
        rateLimited: false,
      });
    }

    const candidatePageUrl = resolveCandidatePageUrl(
      item,
      route,
      topicId,
      sectionId,
    );

    const viaHtml = await probeViaTopicPageHtml(candidatePageUrl);

    return (
      viaHtml ||
      Object.freeze({
        checked: false,
        stream: null,
        linkedUrl: "",
        rateLimited: false,
      })
    );
  }

  async function resolveCachedTopicResult(
    topicId: string,
    cached: ProbedStream,
  ): Promise<HeadlessProbeResult> {
    if (!cached.linkedUrls?.length || !resolveSupplementaryLinksHeadless) {
      return cachedProbeResult(cached);
    }

    const resolved = await resolveSupplementaryLinksHeadless(cached.linkedUrls);

    if (resolved.rateLimited) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    const { linkedUrls: _previousLinkedUrls, ...streamBase } = cached;

    const mergedSupplementary = [
      ...(cached.supplementaryStreams || []),
      ...resolved.streams,
    ];

    const updatedStream: ProbedStream = Object.freeze({
      ...streamBase,
      ...(mergedSupplementary.length
        ? { supplementaryStreams: Object.freeze(mergedSupplementary) }
        : {}),
      ...(resolved.unresolvedUrls.length
        ? { linkedUrls: resolved.unresolvedUrls }
        : {}),
    });

    if (topicId && cachedStreamsById) {
      cachedStreamsById.set(topicId, updatedStream);
    }

    if (resolved.unresolvedUrls.length > 0) {
      return Object.freeze({
        checked: false,
        stream: updatedStream,
        linkedUrl: resolved.unresolvedUrls[0],
        linkedUrls: resolved.unresolvedUrls,
      });
    }

    return Object.freeze({
      checked: true,
      stream: updatedStream,
      linkedUrl: "",
    });
  }

  async function probeResolvedTopic(
    context: HeadlessTopicProbeContext,
  ): Promise<HeadlessProbeResult> {
    const { itemPostRoute, topicId, isApiTrack } = context;
    const cached = findCachedTopicStream(topicId, itemPostRoute);

    if (cached) {
      return resolveCachedTopicResult(topicId, cached);
    }

    if (isRateLimited()) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    const viaApiRoute = await probeViaApiRouteIfEligible(isApiTrack, topicId);

    if (viaApiRoute) {
      return viaApiRoute;
    }

    return probeTopicFallbackRoutes(context);
  }

  async function probeSingleTopicHeadless(
    item: ProbeTopicInput,
  ): Promise<HeadlessProbeResult> {
    scanDomPropsOnce();
    const context = resolveTopicProbeContext(item);

    return probeResolvedTopic(context);
  }

  return Object.freeze({ probeSingleTopicHeadless });
}
