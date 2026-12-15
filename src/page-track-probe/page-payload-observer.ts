import {
  extractFeaturedMediaEmbed,
  mergeTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { normalizeEmbedPlayerUrl } from "../lib/media/embed-player.ts";
import { extractMediaFromJson } from "./media-extraction.ts";
import {
  extractDocumentsFromPayload,
  looksLikeGenericTopicPayload,
} from "./topic-payload.ts";
import {
  isObjectRecord,
  tryParseJson,
  tryParseUrl,
} from "./link-extraction.ts";
import type { ExternalValue } from "../lib/security/external-values.ts";
import type { ExtractedMedia, ObservedState, ProbedStream } from "./types.ts";

interface PagePayloadObserverDependencies {
  readonly observedState: ObservedState;
  readonly cachedFileAttachmentsByTopicId: Map<string, TopicCompanionDocuments>;
  readonly cachedTopicDocumentsByTopicId: Map<string, TopicCompanionDocuments>;
  readonly knownTopicsById: Map<string, { readonly title: string }>;
  readonly extractTopicsFromJson: (parsed: ExternalValue) => void;
  readonly cacheExtractedStream: (
    topicId: string,
    media: ExtractedMedia,
    documents: TopicCompanionDocuments | null,
    linkedUrls: readonly string[],
  ) => ProbedStream;
  readonly collectSupplementaryLinkedPostUrls: (
    payload: ExternalValue,
    pageUrl: string,
  ) => readonly string[];
  readonly observeSpaceAndFilesMetadata: (
    resolved: URL | null,
    parsed: ExternalValue,
    currentTopicId: string,
    headers: Readonly<Record<string, string>>,
    withCredentials: boolean,
  ) => void;
  readonly observeCurrentSpacePostDetail: (
    resolved: URL,
    parsed: ExternalValue,
  ) => void;
  readonly emitObservedMediaTracks: (media: ExtractedMedia) => void;
  readonly decodeApiTrackEnvelope: (
    body: string,
    topicId?: string,
  ) => Promise<{
    readonly validEnvelope: boolean;
    readonly stream: ProbedStream | null;
  }>;
  readonly emitPageTopicDocuments: (documents: TopicCompanionDocuments) => void;
  readonly emitCurrentTrackStream: (
    stream: Pick<ProbedStream, "url" | "mediaUrl" | "embedUrl">,
  ) => void;
}

export function createPagePayloadObserver({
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
}: PagePayloadObserverDependencies) {
  const sidebarRoutePath =
    /^\/c\/([^/]+)\/sections\/([^/]+)\/lessons\/([^/]+)/i;

  function observeCurrentGenericTopic(
    resolved: URL,
    parsed: ExternalValue,
    currentTopicId: string,
    currentSectionId: string,
    headers: Readonly<Record<string, string>>,
    withCredentials: boolean,
  ): void {
    const media = extractMediaFromJson(parsed);
    const embeddedVideo = extractFeaturedMediaEmbed(parsed, location.href);

    const embedUrl = embeddedVideo
      ? normalizeEmbedPlayerUrl(embeddedVideo.url)
      : null;

    if (!media.mediaUrl && !embedUrl && !looksLikeGenericTopicPayload(parsed)) {
      return;
    }

    observedState.genericTopicTemplate = Object.freeze({
      url: resolved.href,
      topicId: currentTopicId,
      sectionId:
        currentSectionId && resolved.href.includes(currentSectionId)
          ? currentSectionId
          : "",
      headers: Object.freeze({ ...headers }),
      withCredentials,
    });

    const cachedTitle = knownTopicsById.get(currentTopicId)?.title || "";

    const combinedDocuments =
      mergeTopicCompanionDocuments(
        extractDocumentsFromPayload(parsed, cachedTitle, location.href),
        cachedFileAttachmentsByTopicId.get(currentTopicId),
      ) ?? null;

    if (combinedDocuments) {
      cachedTopicDocumentsByTopicId.set(currentTopicId, combinedDocuments);
      emitPageTopicDocuments(combinedDocuments);
    }

    if (media.mediaUrl) {
      cacheExtractedStream(
        currentTopicId,
        media,
        combinedDocuments,
        collectSupplementaryLinkedPostUrls(parsed, location.href),
      );

      return;
    }

    if (embedUrl) {
      emitCurrentTrackStream({ url: "", mediaUrl: "", embedUrl });
    }
  }

  function inspectGenericJsonResponse(
    requestUrl: string,
    text: string,
    headers: Readonly<Record<string, string>>,
    withCredentials = true,
  ): void {
    if (!text || text.length > 4_000_000) {
      return;
    }

    const trimmed = text.trimStart();

    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
      return;
    }

    const parsed = tryParseJson(trimmed);

    if (!parsed) {
      return;
    }

    extractTopicsFromJson(parsed);
    const resolved = tryParseUrl(requestUrl);
    const route = sidebarRoutePath.exec(location.pathname);
    const queryTopicId = new URLSearchParams(location.search).get("conteudo");
    const currentSectionId = route?.[2] || "";
    const currentTopicId = route?.[3] || queryTopicId || "";

    observeSpaceAndFilesMetadata(
      resolved,
      parsed,
      currentTopicId,
      headers,
      withCredentials,
    );

    if (
      resolved &&
      /\/internal_api\/(?:media_settings|media_transcripts|spaces\/\d+\/posts\/|post_details)\b/i.test(
        resolved.pathname,
      )
    ) {
      emitObservedMediaTracks(extractMediaFromJson(parsed));
    }

    if (resolved) {
      observeCurrentSpacePostDetail(resolved, parsed);
    }

    if (!currentTopicId || !resolved?.href.includes(currentTopicId)) {
      return;
    }

    if (isObjectRecord(parsed) && typeof parsed.content === "string") {
      decodeApiTrackEnvelope(text, currentTopicId)
        .then(({ validEnvelope, stream }) => {
          if (!validEnvelope) {
            return;
          }

          observedState.apiTrackTemplate = Object.freeze({
            url: resolved.href,
            headers: Object.freeze({ ...headers }),
            withCredentials,
            topicIdToken: currentTopicId,
          });

          if (stream) {
            emitCurrentTrackStream(stream);
          }
        })
        .catch(() => {});

      return;
    }

    observeCurrentGenericTopic(
      resolved,
      parsed,
      currentTopicId,
      currentSectionId,
      headers,
      withCredentials,
    );
  }

  return Object.freeze({ inspectGenericJsonResponse });
}
