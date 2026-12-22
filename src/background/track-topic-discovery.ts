import {
  isDuplicateDocumentsForOtherTopic,
  isDuplicateStreamForOtherTopic,
  isMismatchedTopicMarkdownTitle,
} from "../lib/track/track-uniqueness.ts";
import {
  isSingleLinkStubDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import type {
  DiscoveredTopicStream,
  ProbedStream,
  StoreDiscoveredTopicOptions,
  TrackScan,
} from "./types.ts";
import {
  cleanLinkedTitle,
  mergeCapturedStream,
  resolvedEntryTitle,
  resolvedTopicTitle,
} from "./track-topic-stream-merge.ts";

interface TrackTopicDiscoveryDependencies {
  readonly updateTrackScan: (
    scanId: string,
    transform: (scan: TrackScan) => TrackScan | null,
  ) => Promise<TrackScan | null>;
}

function hasInvalidPassiveDocuments(
  scan: TrackScan,
  topicIndex: number,
  expectedTitle: string,
  documents: TopicCompanionDocuments | undefined,
  linkedPostMode = false,
): boolean {
  if (!documents) {
    return false;
  }

  if (
    isDuplicateDocumentsForOtherTopic(scan.discovered, topicIndex, documents)
  ) {
    return true;
  }

  return (
    !linkedPostMode && isMismatchedTopicMarkdownTitle(expectedTitle, documents)
  );
}

function withoutInvalidPassiveDocuments(
  stream: ProbedStream,
  invalidDocuments: boolean,
): ProbedStream {
  if (!invalidDocuments) {
    return stream;
  }

  const { documents: _ignoredDocuments, ...streamWithoutDocuments } = stream;

  return Object.freeze(streamWithoutDocuments);
}

function secondaryDocumentsAsExtraNote(
  previous: DiscoveredTopicStream | undefined,
  incoming: ProbedStream,
  noteTitle: string,
  linkedPostMode = false,
): { readonly title: string; readonly sourceUrl?: string } | undefined {
  if (!linkedPostMode || !previous?.documents || !incoming.documents) {
    return undefined;
  }

  return {
    title: noteTitle,
    ...(incoming.sourceUrl ? { sourceUrl: incoming.sourceUrl } : {}),
  };
}

function shouldPromoteLinkedVideoMarkdown(
  previous: DiscoveredTopicStream | undefined,
  incoming: ProbedStream,
  linkedPostMode = false,
): boolean {
  if (!linkedPostMode || !incoming.documents?.markdown.trim()) {
    return false;
  }

  const incomingHasVideo = Boolean(incoming.url || incoming.embedUrl);
  const previousHasVideo = Boolean(previous?.url || previous?.embedUrl);

  if (!incomingHasVideo || previousHasVideo) {
    return false;
  }

  return isSingleLinkStubDocuments(previous?.documents);
}

function createDiscoveredTopicEntry(
  scan: TrackScan,
  topicIndex: number,
  item: TrackScan["topics"][number],
  stream: ProbedStream,
  options: StoreDiscoveredTopicOptions | undefined,
  invalidDocuments: boolean,
): DiscoveredTopicStream {
  const effectiveStream = withoutInvalidPassiveDocuments(
    stream,
    invalidDocuments,
  );

  const previous = scan.discovered.find(
    (discovered) => discovered.topicIndex === topicIndex,
  );

  const noteTitle =
    cleanLinkedTitle(effectiveStream.linkedTitle || "") || "Post";

  const incomingVideoTitle = effectiveStream.linkedTitle
    ? resolvedTopicTitle(item.fileTitle, effectiveStream.linkedTitle)
    : item.fileTitle;

  const preferSecondaryMarkdown = shouldPromoteLinkedVideoMarkdown(
    previous,
    effectiveStream,
    options?.linkedPostMode,
  );

  const secondaryAsExtraNote = preferSecondaryMarkdown
    ? undefined
    : secondaryDocumentsAsExtraNote(
        previous,
        effectiveStream,
        noteTitle,
        options?.linkedPostMode,
      );

  const merged = mergeCapturedStream(previous || null, effectiveStream, {
    appendDistinctVideo: options?.appendDistinctVideo,
    preferSecondaryMarkdown,
    secondaryAsExtraNote,
    primaryTitleForSplit: previous?.title || item.fileTitle,
    incomingVideoTitle,
  });

  const title = resolvedEntryTitle(
    item.fileTitle,
    previous?.title,
    effectiveStream.url ? effectiveStream.linkedTitle : undefined,
    Boolean(merged.extraVideos?.length),
  );

  const sourceUrl =
    (previous?.url ? previous.sourceUrl : effectiveStream.sourceUrl) ||
    previous?.sourceUrl ||
    item.url;

  return Object.freeze({
    ...merged,
    title,
    sourceUrl,
    folderPath: item.folderPath,
    topicIndex,
  });
}

export function createTrackTopicDiscoveryService({
  updateTrackScan,
}: TrackTopicDiscoveryDependencies) {
  function scanWithTopicCursor(
    scan: TrackScan,
    nextTopicIndex: (scan: TrackScan) => number,
  ): TrackScan | null {
    const updatedNextTopicIndex = nextTopicIndex(scan);

    if (updatedNextTopicIndex === scan.nextTopicIndex) {
      return null;
    }

    return Object.freeze({ ...scan, nextTopicIndex: updatedNextTopicIndex });
  }

  /**
   * Stores a discovered stream for a specific item index inside a scan,
   * preserving previously discovered master URLs, subtitles, qualities, and
   * extra linked posts or videos on merge.
   */
  async function storeTopic(
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    nextTopicIndex: (scan: TrackScan) => number,
    options?: StoreDiscoveredTopicOptions,
  ): Promise<void> {
    await updateTrackScan(scanId, (scan) => {
      const item = scan.topics?.[topicIndex];

      if (!item || scan.status !== "scanning") {
        return null;
      }

      const enforceUniqueAcrossTopics = Boolean(
        options?.rejectDuplicateFromOtherTopic,
      );

      const duplicateStream =
        enforceUniqueAcrossTopics &&
        !options?.appendDistinctVideo &&
        isDuplicateStreamForOtherTopic(scan.discovered, topicIndex, stream);

      if (duplicateStream) {
        return scanWithTopicCursor(scan, nextTopicIndex);
      }

      const invalidDocuments =
        enforceUniqueAcrossTopics &&
        hasInvalidPassiveDocuments(
          scan,
          topicIndex,
          item.fileTitle,
          stream.documents,
          options?.linkedPostMode,
        );

      if (invalidDocuments && !stream.url) {
        return scanWithTopicCursor(scan, nextTopicIndex);
      }

      const entry = createDiscoveredTopicEntry(
        scan,
        topicIndex,
        item,
        stream,
        options,
        invalidDocuments,
      );

      return Object.freeze({
        ...scan,
        discovered: [
          ...scan.discovered.filter(
            (discovered) => discovered.topicIndex !== topicIndex,
          ),
          entry,
        ],
        nextTopicIndex: nextTopicIndex(scan),
      });
    });
  }

  function createTopicStorageMethod(
    nextTopicIndex: (scan: TrackScan) => number,
  ): (
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    options?: StoreDiscoveredTopicOptions,
  ) => Promise<void> {
    return (scanId, topicIndex, stream, options) =>
      storeTopic(scanId, topicIndex, stream, nextTopicIndex, options);
  }

  const storeDiscoveredTopic = createTopicStorageMethod(
    (scan) => scan.nextTopicIndex,
  );

  const storeDiscoveredTopicAndAdvance = createTopicStorageMethod((scan) =>
    Math.min(scan.topics.length, scan.nextTopicIndex + 1),
  );

  return Object.freeze({
    storeDiscoveredTopic,
    storeDiscoveredTopicAndAdvance,
  });
}
