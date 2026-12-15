import {
  isDuplicateDocumentsForOtherTopic,
  isDuplicateStreamForOtherTopic,
  isMismatchedTopicMarkdownTitle,
} from "../lib/track/track-uniqueness.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import type {
  DiscoveredTopicStream,
  ProbedStream,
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

export function createTrackTopicDiscoveryService({
  updateTrackScan,
}: TrackTopicDiscoveryDependencies) {
  function scanWithCheckedAdvance(
    scan: TrackScan,
    countChecked: boolean,
  ): TrackScan | null {
    return countChecked
      ? Object.freeze({
          ...scan,
          nextTopicIndex: Math.min(scan.topics.length, scan.nextTopicIndex + 1),
        })
      : null;
  }

  function hasInvalidPassiveDocuments(
    scan: TrackScan,
    topicIndex: number,
    expectedTitle: string,
    documents: TopicCompanionDocuments | undefined,
    linkedPostMode: boolean | undefined,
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
      !linkedPostMode &&
      isMismatchedTopicMarkdownTitle(expectedTitle, documents)
    );
  }

  /**
   * Stores a discovered stream for a specific item index inside a scan,
   * preserving previously discovered master URLs, subtitles, qualities, and
   * extra linked posts or videos on merge.
   */
  async function storeDiscoveredTopic(
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    countChecked = false,
    options?: {
      readonly appendDistinctVideo?: boolean;
      readonly linkedPostMode?: boolean;
      readonly rejectDuplicateFromOtherTopic?: boolean;
    },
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
        return scanWithCheckedAdvance(scan, countChecked);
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
        return scanWithCheckedAdvance(scan, countChecked);
      }

      const { documents: _ignoredDocuments, ...streamWithoutDocuments } =
        stream;

      const effectiveStream: ProbedStream = invalidDocuments
        ? Object.freeze(streamWithoutDocuments)
        : stream;

      const previous = scan.discovered.find(
        (discovered) => discovered.topicIndex === topicIndex,
      );

      const noteTitle =
        cleanLinkedTitle(effectiveStream.linkedTitle || "") || "Post";

      const incomingVideoTitle = effectiveStream.linkedTitle
        ? resolvedTopicTitle(item.fileTitle, effectiveStream.linkedTitle)
        : item.fileTitle;

      const secondaryAsExtraNote =
        options?.linkedPostMode &&
        previous?.documents &&
        effectiveStream.documents
          ? {
              title: noteTitle,
              ...(effectiveStream.sourceUrl
                ? { sourceUrl: effectiveStream.sourceUrl }
                : {}),
            }
          : undefined;

      const merged = mergeCapturedStream(previous || null, effectiveStream, {
        appendDistinctVideo: options?.appendDistinctVideo,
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

      const entry: DiscoveredTopicStream = Object.freeze({
        ...merged,
        title,
        sourceUrl,
        folderPath: item.folderPath,
        topicIndex,
      });

      return Object.freeze({
        ...scan,
        discovered: [
          ...scan.discovered.filter(
            (discovered) => discovered.topicIndex !== topicIndex,
          ),
          entry,
        ],
        nextTopicIndex: countChecked
          ? Math.min(scan.topics.length, scan.nextTopicIndex + 1)
          : scan.nextTopicIndex,
      });
    });
  }

  return Object.freeze({ storeDiscoveredTopic });
}
