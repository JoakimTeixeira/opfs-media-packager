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

import type { ExtractedMedia, ObservedState, ProbedStream } from "./types.ts";

const MAX_GENERIC_JSON_RESPONSE_LENGTH = 4_000_000;
const SIDEBAR_ROUTE_SECTION_ID_INDEX = 2;
const SIDEBAR_ROUTE_TOPIC_ID_INDEX = 3;

const SIDEBAR_ROUTE_PATH =
  /^\/c\/([^/]+)\/sections\/([^/]+)\/lessons\/([^/]+)/i;

interface PagePayloadObserverDependencies {
  readonly observedState: ObservedState;
  readonly cachedFileAttachmentsByTopicId: Map<string, TopicCompanionDocuments>;
  readonly cachedTopicDocumentsByTopicId: Map<string, TopicCompanionDocuments>;
  readonly knownTopicsById: Map<string, { readonly title: string }>;
  readonly extractTopicsFromJson: (parsed: unknown) => void;
  readonly cacheExtractedStream: (
    topicId: string,
    media: ExtractedMedia,
    documents: TopicCompanionDocuments | null,
    linkedUrls: readonly string[],
  ) => ProbedStream;
  readonly collectSupplementaryLinkedPostUrls: (
    payload: unknown,
    pageUrl: string,
  ) => readonly string[];
  readonly observeSpaceAndFilesMetadata: (
    resolved: URL | null,
    parsed: unknown,
    currentTopicId: string,
    headers: Readonly<Record<string, string>>,
    withCredentials: boolean,
  ) => void;
  readonly observeCurrentSpacePostDetail: (
    resolved: URL,
    parsed: unknown,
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

function parseGenericJsonPayload(text: string): unknown {
  if (!text || text.length > MAX_GENERIC_JSON_RESPONSE_LENGTH) {
    return null;
  }

  const trimmed = text.trimStart();

  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return null;
  }

  return tryParseJson(trimmed) || null;
}

function currentTopicRouteIdentifiers(): {
  readonly topicId: string;
  readonly sectionId: string;
} {
  const route = SIDEBAR_ROUTE_PATH.exec(location.pathname);
  const queryTopicId = new URLSearchParams(location.search).get("conteudo");

  return {
    sectionId: route?.[SIDEBAR_ROUTE_SECTION_ID_INDEX] || "",
    topicId: route?.[SIDEBAR_ROUTE_TOPIC_ID_INDEX] || queryTopicId || "",
  };
}

function observeResponseMetadata(
  dependencies: PagePayloadObserverDependencies,
  resolved: URL | null,
  parsed: unknown,
  currentTopicId: string,
  headers: Readonly<Record<string, string>>,
  withCredentials: boolean,
): void {
  dependencies.observeSpaceAndFilesMetadata(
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
    dependencies.emitObservedMediaTracks(extractMediaFromJson(parsed));
  }

  if (resolved) {
    dependencies.observeCurrentSpacePostDetail(resolved, parsed);
  }
}

function observeCurrentTopicPayload(
  dependencies: PagePayloadObserverDependencies,
  {
    resolved,
    parsed,
    currentTopicId,
    currentSectionId,
    text,
    headers,
    withCredentials,
  }: CurrentTopicPayloadInput,
): void {
  if (isObjectRecord(parsed) && typeof parsed.content === "string") {
    dependencies
      .decodeApiTrackEnvelope(text, currentTopicId)
      .then(({ validEnvelope, stream }) => {
        if (!validEnvelope) {
          return;
        }

        dependencies.observedState.apiTrackTemplate = Object.freeze({
          url: resolved.href,
          headers: Object.freeze({ ...headers }),
          withCredentials,
          topicIdToken: currentTopicId,
        });

        if (stream) {
          dependencies.emitCurrentTrackStream(stream);
        }
      })
      .catch(() => {});

    return;
  }

  observeGenericTopic(dependencies, {
    resolved,
    parsed,
    currentTopicId,
    currentSectionId,
    headers,
    withCredentials,
  });
}

interface CurrentTopicPayloadInput {
  readonly resolved: URL;
  readonly parsed: unknown;
  readonly currentTopicId: string;
  readonly currentSectionId: string;
  readonly text: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly withCredentials: boolean;
}

interface GenericTopicObservationInput {
  readonly resolved: URL;
  readonly parsed: unknown;
  readonly currentTopicId: string;
  readonly currentSectionId: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly withCredentials: boolean;
}

function observeGenericTopic(
  dependencies: PagePayloadObserverDependencies,
  input: GenericTopicObservationInput,
): void {
  const {
    resolved,
    parsed,
    currentTopicId,
    currentSectionId,
    headers,
    withCredentials,
  } = input;

  const media = extractMediaFromJson(parsed);
  const embeddedVideo = extractFeaturedMediaEmbed(parsed, location.href);

  const embedUrl = embeddedVideo
    ? normalizeEmbedPlayerUrl(embeddedVideo.url)
    : null;

  if (!media.mediaUrl && !embedUrl && !looksLikeGenericTopicPayload(parsed)) {
    return;
  }

  dependencies.observedState.genericTopicTemplate = Object.freeze({
    url: resolved.href,
    topicId: currentTopicId,
    sectionId:
      currentSectionId && resolved.href.includes(currentSectionId)
        ? currentSectionId
        : "",
    headers: Object.freeze({ ...headers }),
    withCredentials,
  });

  const cachedTitle =
    dependencies.knownTopicsById.get(currentTopicId)?.title || "";

  const combinedDocuments =
    mergeTopicCompanionDocuments(
      extractDocumentsFromPayload(parsed, cachedTitle, location.href),
      dependencies.cachedFileAttachmentsByTopicId.get(currentTopicId),
    ) ?? null;

  if (combinedDocuments) {
    dependencies.cachedTopicDocumentsByTopicId.set(
      currentTopicId,
      combinedDocuments,
    );

    dependencies.emitPageTopicDocuments(combinedDocuments);
  }

  if (media.mediaUrl) {
    dependencies.cacheExtractedStream(
      currentTopicId,
      media,
      combinedDocuments,
      dependencies.collectSupplementaryLinkedPostUrls(parsed, location.href),
    );

    return;
  }

  if (embedUrl) {
    dependencies.emitCurrentTrackStream({ url: "", mediaUrl: "", embedUrl });
  }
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
  const observerDependencies: PagePayloadObserverDependencies = {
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
  };

  function inspectGenericJsonResponse(
    requestUrl: string,
    text: string,
    headers: Readonly<Record<string, string>>,
    withCredentials = true,
  ): void {
    const parsed = parseGenericJsonPayload(text);

    if (!parsed) {
      return;
    }

    extractTopicsFromJson(parsed);
    const resolved = tryParseUrl(requestUrl);

    const { topicId: currentTopicId, sectionId: currentSectionId } =
      currentTopicRouteIdentifiers();

    observeResponseMetadata(
      observerDependencies,
      resolved,
      parsed,
      currentTopicId,
      headers,
      withCredentials,
    );

    if (!currentTopicId || !resolved?.href.includes(currentTopicId)) {
      return;
    }

    observeCurrentTopicPayload(observerDependencies, {
      resolved,
      parsed,
      currentTopicId,
      currentSectionId,
      text,
      headers,
      withCredentials,
    });
  }

  return Object.freeze({ inspectGenericJsonResponse });
}
