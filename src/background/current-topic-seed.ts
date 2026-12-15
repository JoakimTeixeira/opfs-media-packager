import { externalRecord } from "../lib/security/external-values.ts";
import { validTabId } from "../lib/security/security.ts";
import { isSupplementaryLinkedPostUrl } from "../lib/materials/linked-video.ts";
import {
  mergeTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { isApiTrackPage } from "../lib/track/track-adapters.ts";
import type {
  ProbedStream,
  SubtitleCandidate,
  SubtitleTrack,
  TabDetectionState,
  TrackScan,
} from "./types.ts";

interface CurrentTopicSeedDependencies {
  readonly getState: (tabId: number) => Promise<TabDetectionState>;
  readonly resolveExtraSubtitle: (
    track: SubtitleCandidate,
    sourceUrl: string,
    title: string,
    tabId: number,
  ) => Promise<SubtitleTrack | null>;
  readonly uniqueSubtitles: (
    tracks: readonly SubtitleTrack[],
  ) => readonly SubtitleTrack[];
  readonly extractFrameDocuments: (
    tabId: number,
  ) => Promise<TopicCompanionDocuments | undefined>;
  readonly storeDiscoveredTopic: (
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    countChecked?: boolean,
  ) => Promise<void>;
}

export function createCurrentTopicSeedService({
  getState,
  resolveExtraSubtitle,
  uniqueSubtitles,
  extractFrameDocuments,
  storeDiscoveredTopic,
}: CurrentTopicSeedDependencies) {
  function isPresent<Value>(value: Value | null | undefined): value is Value {
    return value !== null && value !== undefined;
  }

  function markdownHasSupplementaryLinkedPost(
    markdown: string,
    pageUrl: string,
  ): boolean {
    if (!markdown || !pageUrl) {
      return false;
    }

    for (const match of markdown.matchAll(/https?:\/\/[^\s)>"]+/gi)) {
      if (isSupplementaryLinkedPostUrl(match[0], pageUrl)) {
        return true;
      }
    }

    return false;
  }

  async function seedCurrentTopicFromTab(
    scanId: string,
    scan: TrackScan,
    sourceTabId: number | null,
  ): Promise<Set<number>> {
    if (!validTabId(sourceTabId)) {
      return new Set();
    }

    const sourceState = await getState(sourceTabId).catch(() => null);
    const activeStream = sourceState?.streams?.[0] || null;

    if (!activeStream || !sourceState) {
      return new Set();
    }

    const currentIdx = scan.topics.findIndex(
      (item) =>
        item.navigationIndex === -1 ||
        (sourceState.pageUrl && item.url === sourceState.pageUrl),
    );

    if (currentIdx < 0) {
      return new Set();
    }

    const pageTracks = externalRecord(
      await chrome.tabs
        .sendMessage(sourceTabId, { type: "collect-page-subtitles" })
        .catch(() => null),
    );

    const rawPageTracks = Array.isArray(pageTracks?.tracks)
      ? await Promise.all(
          (pageTracks.tracks as SubtitleCandidate[]).map((track) =>
            resolveExtraSubtitle(
              track,
              sourceState.pageUrl || "",
              scan.topics[currentIdx]?.fileTitle || scan.title || "",
              sourceTabId,
            ),
          ),
        )
      : [];

    const mergedSubtitles = uniqueSubtitles([
      ...(activeStream.subtitles || []),
      ...(sourceState.subtitles || []),
      ...rawPageTracks.filter(isPresent),
    ]);

    const domDocuments = await extractFrameDocuments(sourceTabId);

    const documents = mergeTopicCompanionDocuments(
      mergeTopicCompanionDocuments(
        activeStream.documents,
        sourceState.documents,
      ),
      domDocuments,
    );

    const hasLinkedPosts = Boolean(
      documents?.markdown &&
      sourceState.pageUrl &&
      markdownHasSupplementaryLinkedPost(
        documents.markdown,
        sourceState.pageUrl,
      ),
    );

    const fullyResolved =
      !hasLinkedPosts &&
      (mergedSubtitles.length > 0 || isApiTrackPage(sourceState.pageUrl));

    await storeDiscoveredTopic(
      scanId,
      currentIdx,
      {
        ...activeStream,
        subtitles: mergedSubtitles,
        ...(documents ? { documents } : {}),
      },
      fullyResolved,
    );

    return fullyResolved ? new Set([currentIdx]) : new Set();
  }

  return Object.freeze({ seedCurrentTopicFromTab });
}
