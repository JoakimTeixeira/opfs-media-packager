import type { ExternalValue } from "../lib/security/external-values.ts";
import {
  extractRichTextLinkedPostUrls,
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

const MAX_TOPIC_RECORD_ATTRIBUTE_LENGTH = 4_000_000;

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

const itemMarkerKeys = Object.freeze([
  "section_id",
  "sectionId",
  "course_section_id",
  "capitulo_id",
  "lesson_type",
  "lessonType",
  "tipo",
  "is_completed",
  "completed",
  "status",
  "featured_media",
  "duration",
  "video",
]);

function validIdentifierString(rawValue: ExternalValue): string {
  if (typeof rawValue === "number") {
    return String(rawValue);
  }

  if (typeof rawValue === "string" && /^[a-z0-9-]{1,64}$/i.test(rawValue)) {
    return rawValue;
  }

  return "";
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

  function collectSupplementaryLinkedPostUrls(
    payload: ExternalValue,
    fallbackPageUrl: string,
  ): string[] {
    const richText = extractRichTextField(payload);

    if (!richText) {
      return [];
    }

    return extractRichTextLinkedPostUrls(richText, fallbackPageUrl)
      .filter((url) => isSupplementaryLinkedPostUrl(url, fallbackPageUrl))
      .filter((url, index, all) => all.indexOf(url) === index)
      .slice(0, 5);
  }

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

  function mergeLinkedStreamDocuments(
    parentDocuments: TopicCompanionDocuments | null,
    linkedStream: ProbedStream,
  ): ProbedStream {
    if (parentDocuments && linkedStream.documents) {
      const sourceUrl = linkedStream.sourceUrl || "";

      const merged = mergeTopicCompanionDocuments(
        parentDocuments,
        linkedStream.documents,
        {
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

    const documents = parentDocuments || linkedStream.documents || null;

    return documents
      ? Object.freeze({ ...linkedStream, documents })
      : linkedStream;
  }

  function indexTopicRecord(
    record: Record<string, ExternalValue>,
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
    record: Record<string, ExternalValue>,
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

    const topicSectionId =
      validIdentifierString(
        record.section_id ??
          record.sectionId ??
          record.track_section_id ??
          record.capitulo_id,
      ) || inheritedSectionId;

    const nestedTopics =
      record.lessons ||
      record.course_lessons ||
      record.conteudos ||
      record.aulas ||
      record.items;

    if (Array.isArray(nestedTopics) && id) {
      const childSectionTitle = rawTitle || inheritedSectionTitle;

      for (const child of nestedTopics) {
        stack.push({
          node: child,
          sectionId: id,
          sectionTitle: childSectionTitle,
        });
      }
    }

    const hasMarker =
      Boolean(inheritedSectionId) ||
      itemMarkerKeys.some((marker) => marker in record);

    if (id && rawTitle && !Array.isArray(nestedTopics) && hasMarker) {
      indexTopicRecord(
        record,
        id,
        rawTitle,
        topicSectionId,
        inheritedSectionTitle,
      );
    }

    for (const [key, value] of Object.entries(record)) {
      if (
        value &&
        typeof value === "object" &&
        !["lessons", "course_lessons", "items"].includes(key)
      ) {
        stack.push({
          node: value,
          sectionId: inheritedSectionId,
          sectionTitle: inheritedSectionTitle,
        });
      }
    }
  }

  function extractTopicsFromJson(root: ExternalValue): void {
    const stack: TopicStackEntry[] = [
      { node: root, sectionId: "", sectionTitle: "" },
    ];

    const cursor = { visited: 0 };

    while (stack.length && cursor.visited < 6000) {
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
        item.node as Record<string, ExternalValue>,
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

  function emitObservedMediaTracks(media: ExtractedMedia): void {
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

  return Object.freeze({
    extractTopicsFromJson,
    scanDomPropsOnce,
    emitObservedMediaTracks,
    validIdentifierString,
    cacheExtractedStream,
    collectSupplementaryLinkedPostUrls,
    mergeLinkedStreamDocuments,
  });
}
