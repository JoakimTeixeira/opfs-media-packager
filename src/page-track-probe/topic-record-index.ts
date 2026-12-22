import {
  extractRichTextLinkedPostUrls,
  isSingleLinkStubDocuments,
  mergeTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { isSupplementaryLinkedPostUrl } from "../lib/materials/linked-video.ts";
import { normalizeTopicTitleKey } from "../lib/track/track-plan.ts";
import { extractMediaFromJson } from "./media-extraction.ts";
import {
  extractDocumentsFromPayload,
  extractRichTextField,
} from "./topic-payload.ts";
import { firstStringField } from "./subtitle-records.ts";
import { tryParseJson } from "./link-extraction.ts";
import type {
  ExtractedMedia,
  KnownTopicEntry,
  ProbedStream,
  TopicStackEntry,
} from "./types.ts";
import { dataAttributeValue } from "../lib/shared/dom.ts";
import {
  hasTopicRecordMarker,
  inheritedTopicSectionId,
  nestedTopicRecords,
  queueNestedRecordValues,
  queueNestedTopicRecords,
  validIdentifierString,
} from "./topic-record-index-helpers.ts";

const MAX_TOPIC_RECORD_ATTRIBUTE_LENGTH = 4_000_000;
const MAX_LINKED_POST_URLS_PER_TOPIC = 5;
const MAX_TOPIC_JSON_NODES_TO_VISIT = 6000;

interface TopicRecordIndexDependencies {
  readonly observedState: { scannedDomProps: boolean };
  readonly cachedStreamsById: Map<string, ProbedStream>;
  readonly knownTopicsByTitle: Map<string, KnownTopicEntry>;
  readonly knownTopicsBySectionAndTitle: Map<string, KnownTopicEntry>;
  readonly knownTopicsById: Map<string, KnownTopicEntry>;
  readonly emitCurrentTrackStream: (
    stream: Pick<ProbedStream, "url" | "mediaUrl" | "embedUrl">,
  ) => void;
}

function collectSupplementaryLinkedPostUrls(
  payload: unknown,
  fallbackPageUrl: string,
): string[] {
  const richText = extractRichTextField(payload);

  if (!richText) {
    return [];
  }

  return extractRichTextLinkedPostUrls(richText, fallbackPageUrl)
    .filter((url) => isSupplementaryLinkedPostUrl(url, fallbackPageUrl))
    .filter((url, index, all) => all.indexOf(url) === index)
    .slice(0, MAX_LINKED_POST_URLS_PER_TOPIC);
}

function emitObservedMediaTracks(
  media: ExtractedMedia,
  emitCurrentTrackStream: TopicRecordIndexDependencies["emitCurrentTrackStream"],
): void {
  if (media.subtitles.length > 0) {
    window.postMessage(
      {
        source: "opfs-media-packager",
        type: "page-subtitle-tracks",
        pageUrl: location.href,
        tracks: media.subtitles,
      },
      location.origin,
    );
  }

  if (media.mediaUrl) {
    emitCurrentTrackStream({ url: "", mediaUrl: media.mediaUrl });
  }
}

function shouldPromoteLinkedVideoDocuments(
  parentDocuments: TopicCompanionDocuments,
  linkedStream: ProbedStream,
): boolean {
  if (!linkedStream.documents?.markdown.trim()) {
    return false;
  }

  const hasLinkedVideo = Boolean(
    linkedStream.mediaUrl || linkedStream.url || linkedStream.embedUrl,
  );

  return hasLinkedVideo && isSingleLinkStubDocuments(parentDocuments);
}

function mergeLinkedStreamDocuments(
  parentDocuments: TopicCompanionDocuments | null,
  linkedStream: ProbedStream,
): ProbedStream {
  if (!parentDocuments || !linkedStream.documents) {
    const documents = parentDocuments || linkedStream.documents || null;

    return documents
      ? Object.freeze({ ...linkedStream, documents })
      : linkedStream;
  }

  const shouldPromoteVideoMarkdown = shouldPromoteLinkedVideoDocuments(
    parentDocuments,
    linkedStream,
  );

  const sourceUrl = linkedStream.sourceUrl || "";

  const merged = mergeTopicCompanionDocuments(
    parentDocuments,
    linkedStream.documents,
    shouldPromoteVideoMarkdown
      ? { preferSecondaryMarkdown: true }
      : {
          secondaryAsExtraNote: {
            title: linkedStream.linkedTitle || "Post",
            ...(sourceUrl ? { sourceUrl } : {}),
          },
        },
  );

  return merged
    ? Object.freeze({ ...linkedStream, documents: merged })
    : linkedStream;
}

export function createTopicRecordIndex(
  dependencies: TopicRecordIndexDependencies,
) {
  const {
    observedState,
    cachedStreamsById,
    knownTopicsByTitle,
    knownTopicsBySectionAndTitle,
    knownTopicsById,
    emitCurrentTrackStream,
  } = dependencies;

  function cacheExtractedStream(
    topicId: string,
    media: ExtractedMedia,
    documents: TopicCompanionDocuments | null,
    linkedUrls: readonly string[] = [],
  ): ProbedStream {
    const stream = Object.freeze({
      url: "",
      mediaUrl: media.mediaUrl,
      subtitles: media.subtitles,
      ...(documents ? { documents } : {}),
      ...(linkedUrls.length
        ? { linkedUrls: Object.freeze([...linkedUrls]) }
        : {}),
    });

    cachedStreamsById.set(topicId, stream);

    return stream;
  }

  function indexTopicRecord(
    record: Record<string, unknown>,
    id: string,
    rawTitle: string,
    topicSectionId: string,
    topicSectionTitle = "",
  ): void {
    const media = extractMediaFromJson(record);
    const key = normalizeTopicTitleKey(rawTitle);

    const sectionKey = topicSectionTitle
      ? normalizeTopicTitleKey(topicSectionTitle)
      : "";

    const entry = Object.freeze({
      id,
      sectionId: topicSectionId,
      sectionTitle: topicSectionTitle,
      title: rawTitle,
      mediaUrl: media.mediaUrl,
      subtitles: media.subtitles,
    });

    if (key && (!knownTopicsByTitle.has(key) || media.mediaUrl)) {
      knownTopicsByTitle.set(key, entry);
    }

    if (sectionKey && key) {
      const compositeKey = `${sectionKey}::${key}`;

      if (!knownTopicsBySectionAndTitle.has(compositeKey) || media.mediaUrl) {
        knownTopicsBySectionAndTitle.set(compositeKey, entry);
      }
    }

    if (!knownTopicsById.has(id) || media.mediaUrl) {
      knownTopicsById.set(id, entry);
    }

    if (media.mediaUrl) {
      cacheExtractedStream(
        id,
        media,
        extractDocumentsFromPayload(record, rawTitle, location.href),
        collectSupplementaryLinkedPostUrls(record, location.href),
      );
    }
  }

  function processTopicCandidateRecord(
    record: Record<string, unknown>,
    inheritedSectionId: string,
    inheritedSectionTitle: string,
    stack: TopicStackEntry[],
  ): void {
    const id = validIdentifierString(
      record.id ?? record.item_id ?? record.topicId,
    );

    const rawTitle = firstStringField(record, [
      "name",
      "title",
      "titulo",
      "nome",
    ]);

    const topicSectionId = inheritedTopicSectionId(record, inheritedSectionId);
    const nestedTopics = nestedTopicRecords(record);

    queueNestedTopicRecords(
      nestedTopics,
      id,
      rawTitle,
      inheritedSectionTitle,
      stack,
    );

    const hasMarker = hasTopicRecordMarker(inheritedSectionId, record);

    if (id && rawTitle && !Array.isArray(nestedTopics) && hasMarker) {
      indexTopicRecord(
        record,
        id,
        rawTitle,
        topicSectionId,
        inheritedSectionTitle,
      );
    }

    queueNestedRecordValues(
      record,
      inheritedSectionId,
      inheritedSectionTitle,
      stack,
    );
  }

  function extractTopicsFromJson(root: unknown): void {
    const stack: TopicStackEntry[] = [
      { node: root, sectionId: "", sectionTitle: "" },
    ];

    const cursor = { visited: 0 };

    while (stack.length && cursor.visited < MAX_TOPIC_JSON_NODES_TO_VISIT) {
      cursor.visited += 1;
      const item = stack.pop();

      if (!item?.node || typeof item.node !== "object") {
        continue;
      }

      if (Array.isArray(item.node)) {
        for (const element of [...item.node].reverse()) {
          stack.push({
            node: element,
            sectionId: item.sectionId,
            sectionTitle: item.sectionTitle,
          });
        }

        continue;
      }

      processTopicCandidateRecord(
        item.node as Record<string, unknown>,
        item.sectionId,
        item.sectionTitle,
        stack,
      );
    }
  }

  function scanDomPropsOnce(): void {
    if (observedState.scannedDomProps) {
      return;
    }

    observedState.scannedDomProps = true;

    for (const element of document.querySelectorAll("[data-props]")) {
      const raw = dataAttributeValue(element, "props");

      if (!raw || raw.length > MAX_TOPIC_RECORD_ATTRIBUTE_LENGTH) {
        continue;
      }

      const parsed = tryParseJson(raw);

      if (parsed) {
        extractTopicsFromJson(parsed);
      }
    }
  }

  return Object.freeze({
    extractTopicsFromJson,
    scanDomPropsOnce,
    emitObservedMediaTracks: (media: ExtractedMedia) =>
      emitObservedMediaTracks(media, emitCurrentTrackStream),
    validIdentifierString,
    cacheExtractedStream,
    collectSupplementaryLinkedPostUrls,
    mergeLinkedStreamDocuments,
  });
}
