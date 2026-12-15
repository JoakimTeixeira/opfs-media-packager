import { extractDocumentsFromPayload } from "./topic-payload.ts";
import { extractMediaFromJson } from "./media-extraction.ts";
import type { ExternalValue } from "../lib/security/external-values.ts";
import type { HeadlessProbeResult, ProbedStream } from "./types.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";

interface SpacePostPayloadDependencies {
  readonly cachedStreamsById: Map<string, ProbedStream>;
  readonly resolveEmbedTopicProbeResult: (
    topicId: string,
    payload: ExternalValue,
    media: ReturnType<typeof extractMediaFromJson>,
    documents: TopicCompanionDocuments | null,
    fallbackPageUrl: string,
  ) => HeadlessProbeResult | null;
  readonly documentsOnlyStream: (
    pageUrl: string,
    documents: TopicCompanionDocuments,
  ) => ProbedStream;
}

export function createSpacePostPayload({
  cachedStreamsById,
  resolveEmbedTopicProbeResult,
  documentsOnlyStream,
}: SpacePostPayloadDependencies) {
  function storeCachedStreamKeys(
    cacheKeys: readonly string[],
    stream: ProbedStream,
  ): void {
    for (const cacheKey of cacheKeys) {
      if (cacheKey) {
        cachedStreamsById.set(cacheKey, stream);
      }
    }
  }

  function resolveSpacePostPayload(
    cacheKeys: readonly string[],
    payload: ExternalValue,
    topicTitle: string,
    fallbackPageUrl: string,
    includeEmptyResult: boolean,
  ): HeadlessProbeResult | null {
    const media = extractMediaFromJson(payload);

    const documents = extractDocumentsFromPayload(
      payload,
      topicTitle,
      fallbackPageUrl,
    );

    if (media.mediaUrl) {
      const stream = Object.freeze({
        url: "",
        mediaUrl: media.mediaUrl,
        subtitles: media.subtitles,
        sourceUrl: fallbackPageUrl,
        ...(documents ? { documents } : {}),
      });

      storeCachedStreamKeys(cacheKeys, stream);

      return Object.freeze({ checked: true, stream, linkedUrl: "" });
    }

    const embedResult = resolveEmbedTopicProbeResult(
      cacheKeys[0] || "",
      payload,
      media,
      documents,
      fallbackPageUrl,
    );

    if (embedResult?.stream) {
      storeCachedStreamKeys(cacheKeys, embedResult.stream);

      return embedResult;
    }

    if (documents) {
      const stream = documentsOnlyStream(fallbackPageUrl, documents);

      storeCachedStreamKeys(cacheKeys, stream);

      return Object.freeze({ checked: true, stream, linkedUrl: "" });
    }

    if (!includeEmptyResult) {
      return null;
    }

    return Object.freeze({ checked: true, stream: null, linkedUrl: "" });
  }

  return Object.freeze({ resolveSpacePostPayload });
}
