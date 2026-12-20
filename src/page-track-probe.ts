import { createOriginRequestService } from "./page-track-probe/origin-requests.ts";
import { createLinkedPageResolver } from "./page-track-probe/linked-page-resolver.ts";
import { createTopicFileProbe } from "./page-track-probe/topic-file-probe.ts";
import { installPageRequestObservers } from "./page-track-probe/request-observers.ts";
import { createTopicRecordIndex } from "./page-track-probe/topic-record-index.ts";
import { createApiTrackDecoder } from "./page-track-probe/api-track-decoder.ts";
import { installPageRuntimeMessageHandler } from "./page-track-probe/runtime-message-handler.ts";
import { createTopicProbeBatch } from "./page-track-probe/topic-probe-batch.ts";
import { createSpaceOutlinePublisher } from "./page-track-probe/space-outline-publisher.ts";
import { createPageMediaFetcher } from "./page-track-probe/page-media-fetch.ts";
import { createApiTrackProbe } from "./page-track-probe/api-track-probe.ts";
import { createSpacePostRecords } from "./page-track-probe/space-post-records.ts";
import { createSpacePostPagination } from "./page-track-probe/space-post-pagination.ts";
import { createGenericTopicApiProbe } from "./page-track-probe/generic-topic-api-probe.ts";
import { createSpacePostDetailObserver } from "./page-track-probe/space-post-detail.ts";
import { createSpaceOutlineMetadataObserver } from "./page-track-probe/space-outline-metadata-observer.ts";
import { createPagePayloadObserver } from "./page-track-probe/page-payload-observer.ts";
import { createTopicPageFallback } from "./page-track-probe/topic-page-fallback.ts";
import { createTopicRouteResolver } from "./page-track-probe/topic-route-resolver.ts";
import { createPageTrackMessages } from "./page-track-probe/page-track-messages.ts";
import { createSpacePostPayload } from "./page-track-probe/space-post-payload.ts";
import { createHeadlessTopicProbe } from "./page-track-probe/headless-topic-probe.ts";
import { createApiResponseObserver } from "./page-track-probe/api-response-observer.ts";
import { observeSpaNavigation } from "./page-track-probe/spa-navigation-observer.ts";
import { isObjectRecord } from "./page-track-probe/link-extraction.ts";
import { firstStringField } from "./page-track-probe/subtitle-records.ts";
import type {
  CurrentPageOutlineTopic,
  KnownTopicEntry,
  ObservedState,
  ProbeWindow,
  ProbedStream,
  SpaceMetadata,
  SpacePostOutlineItem,
  SpacePostsState,
  SpaceSectionOutline,
} from "./page-track-probe/types.ts";
// This main-world probe observes track content requests made by the signed-in
// page and runs headless parallel probes on demand. It emits only media URLs,
// never headers, cookies, tokens, or raw response payloads.

import { normalizeTopicTitleKey } from "./lib/track/track-plan.ts";
import type { TopicCompanionDocuments } from "./lib/materials/topic-assets.ts";

const probeWindow = globalThis.self as ProbeWindow;

if (!probeWindow.__opfsMediaPackagerProbeLoaded) {
  probeWindow.__opfsMediaPackagerProbeLoaded = true;
  const apiContentPath = /(?:^|\/)cursos\/conteudo\/(\d+)\.json(?:[?#]|$)/;

  const API_TRACK_CONCURRENCY = 1;

  const nativeFetch: typeof fetch | null =
    typeof globalThis.fetch === "function"
      ? globalThis.fetch.bind(globalThis)
      : null;

  const { fetchMediaFromPage } = createPageMediaFetcher({
    nativeFetch,
    getPageUrl: () => location.href,
    getPageOrigin: () => location.origin,
  });

  // Kept strictly inside this closure; never serialized or sent out of the page.
  const observedState: ObservedState = {
    apiTrackTemplate: null,
    genericTopicTemplate: null,
    spaceId: "",
    publishedSpaceOutlineFingerprint: "",
    scannedDomProps: false,
    scannedPerformanceResources: false,
    defaultApiEndpointFailed: false,
  };

  const observedSpaceMetadata: { current: SpaceMetadata | null } = {
    current: null,
  };

  const observedSpaceSectionOutline: { current: SpaceSectionOutline | null } = {
    current: null,
  };

  const currentPageOutlineTopic: {
    current: CurrentPageOutlineTopic | null;
  } = { current: null };

  const spacePostsState: SpacePostsState = {
    spaceKey: "",
    spaceId: "",
    spaceSlug: "",
    trackTitle: "",
    listUrlTemplate: "",
    headers: Object.freeze({}),
    withCredentials: true,
    nextPage: 1,
    hasNextPage: false,
    loadingRemaining: false,
    eligible: false,
    recordsByKey: new Map<string, SpacePostOutlineItem>(),
  };

  const cachedStreamsById = new Map<string, ProbedStream>();
  const knownTopicsByTitle = new Map<string, KnownTopicEntry>();
  const knownTopicsBySectionAndTitle = new Map<string, KnownTopicEntry>();
  const knownTopicsById = new Map<string, KnownTopicEntry>();

  const lookupKnownTopic = (
    title: string,
    sectionTitle = "",
  ): KnownTopicEntry | undefined => {
    const key = normalizeTopicTitleKey(title);

    if (!key) {
      return undefined;
    }

    const sectionKey = sectionTitle ? normalizeTopicTitleKey(sectionTitle) : "";

    if (sectionKey) {
      const scoped = knownTopicsBySectionAndTitle.get(`${sectionKey}::${key}`);

      if (scoped) {
        return scoped;
      }
    }

    return knownTopicsByTitle.get(key);
  };

  const { emitPageTopicDocuments, emitCurrentTrackStream } =
    createPageTrackMessages();

  const {
    resolveTopicId,
    resolveCandidatePageUrl,
    effectiveGenericTopicTemplate,
  } = createTopicRouteResolver({ observedState, lookupKnownTopic });

  const { decodeApiTrackEnvelope } = createApiTrackDecoder(cachedStreamsById);

  const originRequestService = createOriginRequestService({
    nativeFetch,
    decodeApiTrackEnvelope,
  });

  const {
    originRateLimiter,
    fetchOriginResponseWithBackoff,
    fetchApiTrackWithBackoff,
  } = originRequestService;

  const { probeViaApiTrackEndpoint } = createApiTrackProbe({
    observedState,
    getOrigin: () => location.origin,
    fetchApiTrackWithBackoff,
  });

  const cachedFileAttachmentsByTopicId = new Map<
    string,
    TopicCompanionDocuments
  >();

  const cachedTopicDocumentsByTopicId = new Map<
    string,
    TopicCompanionDocuments
  >();

  const cachedSpaceOutlinesBySlug = new Map<
    string,
    { readonly title: string; readonly topics: readonly unknown[] }
  >();

  const linkedPageResolver = createLinkedPageResolver({
    effectiveGenericTopicTemplate,
    fetchOriginResponseWithBackoff,
  });

  const {
    fetchGenericTopicPayload,
    resolveLinkedVideoHeadless,
    resolveSupplementaryLinksHeadless,
  } = linkedPageResolver;

  const topicRecordIndex = createTopicRecordIndex({
    observedState,
    cachedStreamsById,
    knownTopicsByTitle,
    knownTopicsBySectionAndTitle,
    knownTopicsById,
    emitCurrentTrackStream,
  });

  const {
    extractTopicsFromJson,
    scanDomPropsOnce,
    emitObservedMediaTracks,
    validIdentifierString,
    cacheExtractedStream,
    collectSupplementaryLinkedPostUrls,
    mergeLinkedStreamDocuments,
  } = topicRecordIndex;

  const {
    buildSpaceSectionOutlineTopics,
    currentSpaceSlugFromLocation,
    publishTrackOutlineIfChanged,
    publishSpaceSectionOutline,
    observeCurrentPageOutlineTopic,
    publishSpacePostsOutline,
  } = createSpaceOutlinePublisher({
    observedState,
    observedSpaceSectionOutline,
    currentPageOutlineTopic,
    spacePostsState,
    cachedSpaceOutlinesBySlug,
    validIdentifierString,
    firstStringField,
    isObjectRecord,
  });

  const {
    resetSpacePostsStateIfNeeded,
    ingestSpacePostRecords,
    observeSpacePostsList,
  } = createSpacePostRecords({
    state: spacePostsState,
    observedState,
    getSpaceMetadata: () => observedSpaceMetadata.current,
    validIdentifierString,
    resolveSpacePostPayload: (...parameters) =>
      resolveSpacePostPayload(...parameters),
    publishSpacePostsOutline,
  });

  const { loadRemainingSpacePostsPages } = createSpacePostPagination({
    state: spacePostsState,
    getSpaceMetadata: () => observedSpaceMetadata.current,
    isRateLimited: () => originRateLimiter.tripped,
    resetSpacePostsStateIfNeeded,
    ingestSpacePostRecords,
    publishSpacePostsOutline,
    fetchOriginResponseWithBackoff,
  });

  const { observeCurrentSpacePostDetail } = createSpacePostDetailObserver({
    observedState,
    validIdentifierString,
    resolveSpacePostPayload: (...parameters) =>
      resolveSpacePostPayload(...parameters),
    emitPageTopicDocuments,
    emitCurrentTrackStream,
  });

  const topicFileProbe = createTopicFileProbe({
    spaceId: () => observedState.spaceId,
    cachedFileAttachmentsByTopicId,
    fetchOriginResponseWithBackoff,
  });

  const {
    collectPayloadLinkedUrls,
    documentsOnlyStream,
    optionalDocumentsStream,
    fetchTopicFileAttachments,
  } = topicFileProbe;

  const { observeSpaceAndFilesMetadata } = createSpaceOutlineMetadataObserver({
    observedState,
    observedSpaceMetadata,
    observedSpaceSectionOutline,
    cachedFileAttachmentsByTopicId,
    cachedTopicDocumentsByTopicId,
    validIdentifierString,
    buildSpaceSectionOutlineTopics,
    publishSpaceSectionOutline,
    observeCurrentPageOutlineTopic,
    observeSpacePostsList,
    emitPageTopicDocuments,
  });

  const { resolveEmbedTopicProbeResult, probeViaGenericTopicApi } =
    createGenericTopicApiProbe({
      cachedStreamsById,
      effectiveGenericTopicTemplate,
      fetchGenericTopicPayload,
      fetchTopicFileAttachments,
      resolveLinkedVideoHeadless,
      resolveSupplementaryLinksHeadless,
      mergeLinkedStreamDocuments,
      collectSupplementaryLinkedPostUrls,
      cacheExtractedStream,
      collectPayloadLinkedUrls,
      optionalDocumentsStream,
      documentsOnlyStream,
    });

  const { inspectApiTrackResponse, copyHeaders } = createApiResponseObserver({
    decodeApiTrackEnvelope,
    emitCurrentTrackStream,
  });

  const { inspectGenericJsonResponse } = createPagePayloadObserver({
    observedState,
    cachedFileAttachmentsByTopicId,
    cachedTopicDocumentsByTopicId,
    knownTopicsById,
    extractTopicsFromJson,
    cacheExtractedStream,
    collectSupplementaryLinkedPostUrls,
    observeSpaceAndFilesMetadata,
    observeCurrentSpacePostDetail,
    emitObservedMediaTracks,
    decodeApiTrackEnvelope,
    emitPageTopicDocuments,
    emitCurrentTrackStream,
  });

  const {
    probeViaTopicPageHtml,
    shouldSkipHtmlFallback,
    cachedProbeResult,
    probeViaSpacePostApi,
    findCachedTopicStream,
    probeViaApiRouteIfEligible,
  } = createTopicPageFallback({
    observedState,
    spacePostsState,
    cachedStreamsById,
    fetchOriginResponseWithBackoff,
    resolveLinkedVideoHeadless,
    probeViaApiTrackEndpoint,
    validIdentifierString,
    resolveSpacePostPayload: (...parameters) =>
      resolveSpacePostPayload(...parameters),
  });

  const { resolveSpacePostPayload } = createSpacePostPayload({
    cachedStreamsById,
    resolveEmbedTopicProbeResult,
    documentsOnlyStream,
  });

  const { probeSingleTopicHeadless } = createHeadlessTopicProbe({
    scanDomPropsOnce,
    resolveTopicId,
    lookupKnownTopic,
    knownTopicsById,
    findCachedTopicStream,
    cachedProbeResult,
    cachedStreamsById,
    resolveSupplementaryLinksHeadless,
    isRateLimited: () => originRateLimiter.tripped,
    probeViaApiRouteIfEligible,
    resolveCandidatePageUrl,
    probeViaSpacePostApi,
    probeViaGenericTopicApi,
    shouldSkipHtmlFallback,
    probeViaTopicPageHtml,
  });

  const { handleBatchProbe } = createTopicProbeBatch({
    apiTrackConcurrency: API_TRACK_CONCURRENCY,
    originRateLimiter,
    probeSingleTopicHeadless,
  });

  installPageRuntimeMessageHandler({
    observedState,
    cachedSpaceOutlinesBySlug,
    currentSpaceSlugFromLocation,
    publishTrackOutlineIfChanged,
    loadRemainingSpacePostsPages,
    handleBatchProbe,
    fetchMediaFromPage,
  });

  installPageRequestObservers({
    apiContentPath,
    observedState,
    copyHeaders,
    inspectApiTrackResponse,
    inspectGenericJsonResponse,
  });

  observeSpaNavigation(() => {
    observedState.publishedSpaceOutlineFingerprint = "";
    const slugKey = currentSpaceSlugFromLocation();
    const cached = slugKey ? cachedSpaceOutlinesBySlug.get(slugKey) : null;

    if (cached) {
      publishTrackOutlineIfChanged(cached.title, cached.topics);
    }
  });
}
