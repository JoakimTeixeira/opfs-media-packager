import type {
  HeadlessProbeResult,
  KnownTopicEntry,
  ProbeTopicInput,
  ProbedStream,
} from "./types.ts";
import { tryParseUrl } from "./link-extraction.ts";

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

  async function probeSingleTopicHeadless(
    item: ProbeTopicInput,
  ): Promise<HeadlessProbeResult> {
    scanDomPropsOnce();
    const route = sidebarRoutePath.exec(location.pathname);
    const itemParsedUrl = tryParseUrl(item.url);

    const itemRoute = itemParsedUrl
      ? sidebarRoutePath.exec(itemParsedUrl.pathname)
      : null;

    const itemPostRoute = itemParsedUrl
      ? spacePostRoutePath.exec(itemParsedUrl.pathname)
      : null;

    const topicId = resolveTopicId(item, route?.[3] || "");

    const knownByTitle = lookupKnownTopic(item.title, item.sectionTitle);

    const knownById = topicId ? knownTopicsById.get(topicId) : null;

    const sectionId =
      knownById?.sectionId ||
      knownByTitle?.sectionId ||
      route?.[2] ||
      itemRoute?.[2] ||
      "";

    const cached = findCachedTopicStream(topicId, itemPostRoute);

    if (cached) {
      return cachedProbeResult(cached);
    }

    if (isRateLimited()) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    const isApiTrack = /\/courses\//i.test(location.pathname);

    const viaApiRoute = await probeViaApiRouteIfEligible(isApiTrack, topicId);

    if (viaApiRoute) {
      return viaApiRoute;
    }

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

    if (viaHtml) {
      return viaHtml;
    }

    return Object.freeze({
      checked: false,
      stream: null,
      linkedUrl: "",
      rateLimited: false,
    });
  }

  return Object.freeze({ probeSingleTopicHeadless });
}
