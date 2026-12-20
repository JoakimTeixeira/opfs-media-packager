import {
  extractFeaturedMediaEmbed,
  mergeTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { normalizeEmbedPlayerUrl } from "../lib/media/embed-player.ts";
import { extractDocumentsFromPayload } from "./topic-payload.ts";
import { extractMediaFromJson } from "./media-extraction.ts";

import type {
  ExtractedMedia,
  GenericTopicTemplate,
  HeadlessProbeResult,
  LinkedVideoResolution,
  ProbedStream,
  SupplementaryLinksResolution,
} from "./types.ts";

interface GenericTopicApiProbeDependencies {
  readonly cachedStreamsById: Map<string, ProbedStream>;
  readonly effectiveGenericTopicTemplate: (
    topicId: string,
    sectionId: string,
  ) => GenericTopicTemplate | null;
  readonly fetchGenericTopicPayload: (
    template: GenericTopicTemplate,
    topicId: string,
    sectionId: string,
  ) => Promise<{
    readonly rateLimited: boolean;
    readonly payload: unknown;
  }>;
  readonly fetchTopicFileAttachments: (
    topicId: string,
    fallbackPageUrl: string,
    template: GenericTopicTemplate,
  ) => Promise<{
    readonly rateLimited: boolean;
    readonly documents: TopicCompanionDocuments | null;
  }>;
  readonly resolveLinkedVideoHeadless: (
    urls: readonly string[],
  ) => Promise<LinkedVideoResolution>;
  readonly resolveSupplementaryLinksHeadless?: (
    urls: readonly string[],
  ) => Promise<SupplementaryLinksResolution>;
  readonly mergeLinkedStreamDocuments: (
    documents: TopicCompanionDocuments | null,
    stream: ProbedStream,
  ) => ProbedStream;
  readonly collectSupplementaryLinkedPostUrls: (
    payload: unknown,
    pageUrl: string,
  ) => readonly string[];
  readonly cacheExtractedStream: (
    topicId: string,
    media: ExtractedMedia,
    documents: TopicCompanionDocuments | null,
    linkedUrls: readonly string[],
  ) => ProbedStream;
  readonly collectPayloadLinkedUrls: (
    payload: unknown,
    pageUrl: string,
  ) => readonly string[];
  readonly optionalDocumentsStream: (
    pageUrl: string,
    documents: TopicCompanionDocuments | null,
  ) => ProbedStream | null;
  readonly documentsOnlyStream: (
    pageUrl: string,
    documents: TopicCompanionDocuments,
  ) => ProbedStream;
}

const RATE_LIMITED_PROBE_RESULT: HeadlessProbeResult = Object.freeze({
  checked: false,
  stream: null,
  linkedUrl: "",
  rateLimited: true,
});

async function resolveVideoTopicWithSupplementaryLinks(
  topicId: string,
  stream: ProbedStream,
  supplementaryLinks: readonly string[],
  fallbackPageUrl: string,
  cachedStreamsById: Map<string, ProbedStream>,
  resolveSupplementaryLinksHeadless?: GenericTopicApiProbeDependencies["resolveSupplementaryLinksHeadless"],
): Promise<HeadlessProbeResult> {
  if (!supplementaryLinks.length) {
    return Object.freeze({ checked: true, stream, linkedUrl: "" });
  }

  if (!resolveSupplementaryLinksHeadless) {
    return Object.freeze({
      checked: false,
      stream: Object.freeze({ ...stream, sourceUrl: fallbackPageUrl }),
      linkedUrl: supplementaryLinks[0],
      linkedUrls: Object.freeze(supplementaryLinks),
    });
  }

  const resolved = await resolveSupplementaryLinksHeadless(supplementaryLinks);

  if (resolved.rateLimited) {
    return RATE_LIMITED_PROBE_RESULT;
  }

  const { linkedUrls: _previousLinkedUrls, ...streamBase } = stream;

  const enrichedStream: ProbedStream = Object.freeze({
    ...streamBase,
    sourceUrl: fallbackPageUrl,
    ...(resolved.streams.length
      ? { supplementaryStreams: resolved.streams }
      : {}),
    ...(resolved.unresolvedUrls.length
      ? { linkedUrls: resolved.unresolvedUrls }
      : {}),
  });

  cachedStreamsById.set(topicId, enrichedStream);

  if (resolved.unresolvedUrls.length > 0) {
    return Object.freeze({
      checked: false,
      stream: enrichedStream,
      linkedUrl: resolved.unresolvedUrls[0],
      linkedUrls: resolved.unresolvedUrls,
    });
  }

  return Object.freeze({
    checked: true,
    stream: enrichedStream,
    linkedUrl: "",
  });
}

export function createGenericTopicApiProbe({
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
}: GenericTopicApiProbeDependencies) {
  function resolveEmbedTopicProbeResult(
    topicId: string,
    payload: unknown,
    media: ExtractedMedia,
    documents: TopicCompanionDocuments | null,
    fallbackPageUrl: string,
  ): HeadlessProbeResult | null {
    const embeddedVideo = extractFeaturedMediaEmbed(payload, fallbackPageUrl);

    const embedUrl = embeddedVideo
      ? normalizeEmbedPlayerUrl(embeddedVideo.url)
      : null;

    if (!embedUrl) {
      return null;
    }

    const stream: ProbedStream = Object.freeze({
      url: "",
      mediaUrl: "",
      embedUrl,
      subtitles: media.subtitles,
      sourceUrl: fallbackPageUrl,
      ...(documents ? { documents } : {}),
    });

    cachedStreamsById.set(topicId, stream);

    return Object.freeze({ checked: true, stream, linkedUrl: "" });
  }

  async function resolveLinkedUrlsProbeResult(
    topicId: string,
    linkedUrls: readonly string[],
    documents: TopicCompanionDocuments | null,
    fallbackPageUrl: string,
  ): Promise<HeadlessProbeResult | null> {
    if (linkedUrls.length > 1) {
      return Object.freeze({
        checked: false,
        stream: optionalDocumentsStream(fallbackPageUrl, documents),
        linkedUrl: linkedUrls[0],
        linkedUrls: Object.freeze(linkedUrls),
      });
    }

    if (linkedUrls.length !== 1) {
      return null;
    }

    const linked = await resolveLinkedVideoHeadless(linkedUrls);

    if (linked.rateLimited) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    if (linked.stream) {
      const stream = mergeLinkedStreamDocuments(documents, linked.stream);

      cachedStreamsById.set(topicId, stream);

      return Object.freeze({ checked: true, stream, linkedUrl: "" });
    }

    if (linked.fallbackUrl) {
      return Object.freeze({
        checked: false,
        stream: optionalDocumentsStream(fallbackPageUrl, documents),
        linkedUrl: linked.fallbackUrl,
        linkedUrls: Object.freeze([linked.fallbackUrl]),
      });
    }

    return null;
  }

  async function probeViaGenericTopicApi(
    topicId: string,
    sectionId: string,
    fallbackPageUrl: string,
    topicTitle = "",
  ): Promise<HeadlessProbeResult | null> {
    const template = effectiveGenericTopicTemplate(topicId, sectionId);

    if (!template || !topicId) {
      return null;
    }

    const fetched = await fetchGenericTopicPayload(
      template,
      topicId,
      sectionId,
    );

    if (fetched.rateLimited) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    if (!fetched.payload) {
      return null;
    }

    const media = extractMediaFromJson(fetched.payload);

    const filesOutcome = await fetchTopicFileAttachments(
      topicId,
      fallbackPageUrl,
      template,
    );

    if (filesOutcome.rateLimited) {
      return RATE_LIMITED_PROBE_RESULT;
    }

    const documents =
      mergeTopicCompanionDocuments(
        extractDocumentsFromPayload(
          fetched.payload,
          topicTitle,
          fallbackPageUrl,
        ),
        filesOutcome.documents,
      ) ?? null;

    if (media.mediaUrl) {
      const supplementaryLinks = collectSupplementaryLinkedPostUrls(
        fetched.payload,
        fallbackPageUrl,
      );

      const stream = cacheExtractedStream(
        topicId,
        media,
        documents,
        supplementaryLinks,
      );

      return resolveVideoTopicWithSupplementaryLinks(
        topicId,
        stream,
        supplementaryLinks,
        fallbackPageUrl,
        cachedStreamsById,
        resolveSupplementaryLinksHeadless,
      );
    }

    const embedResult = resolveEmbedTopicProbeResult(
      topicId,
      fetched.payload,
      media,
      documents,
      fallbackPageUrl,
    );

    if (embedResult) {
      return embedResult;
    }

    const linkedResult = await resolveLinkedUrlsProbeResult(
      topicId,
      collectPayloadLinkedUrls(fetched.payload, fallbackPageUrl),
      documents,
      fallbackPageUrl,
    );

    if (linkedResult) {
      return linkedResult;
    }

    if (documents) {
      const stream = documentsOnlyStream(fallbackPageUrl, documents);

      cachedStreamsById.set(topicId, stream);

      return Object.freeze({ checked: true, stream, linkedUrl: "" });
    }

    return Object.freeze({ checked: true, stream: null, linkedUrl: "" });
  }

  return Object.freeze({
    resolveEmbedTopicProbeResult,
    probeViaGenericTopicApi,
  });
}
