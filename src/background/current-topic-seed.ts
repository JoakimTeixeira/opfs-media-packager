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
  TrackProbeTopicStorage,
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
    options?: LastFunctionParameter<
      TrackProbeTopicStorage["storeDiscoveredTopic"]
    >,
  ) => Promise<void>;
  readonly storeDiscoveredTopicAndAdvance: (
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    options?: LastFunctionParameter<
      TrackProbeTopicStorage["storeDiscoveredTopicAndAdvance"]
    >,
  ) => Promise<void>;
}

type LastFunctionParameter<
  FunctionType extends (...arguments_: never[]) => unknown,
> = Parameters<FunctionType> extends [...unknown[], infer LastParameter]
  ? LastParameter
  : never;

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

function currentTopicIndex(
  scan: TrackScan,
  sourceState: TabDetectionState,
): number {
  return scan.topics.findIndex(
    (item) =>
      item.navigationIndex === -1 ||
      (sourceState.pageUrl && item.url === sourceState.pageUrl),
  );
}

async function collectCurrentPageSubtitles(
  sourceTabId: number,
  sourceState: TabDetectionState,
  scan: TrackScan,
  topicIndex: number,
  resolveExtraSubtitle: CurrentTopicSeedDependencies["resolveExtraSubtitle"],
): Promise<SubtitleTrack[]> {
  const pageTracks = externalRecord(
    await chrome.tabs
      .sendMessage(sourceTabId, { type: "collect-page-subtitles" })
      .catch(() => null),
  );

  if (!Array.isArray(pageTracks?.tracks)) {
    return [];
  }

  const candidates = pageTracks.tracks as SubtitleCandidate[];

  const resolvedSubtitles = await Promise.all(
    candidates.map((track) =>
      resolveExtraSubtitle(
        track,
        sourceState.pageUrl || "",
        scan.topics[topicIndex]?.fileTitle || scan.title || "",
        sourceTabId,
      ),
    ),
  );

  return resolvedSubtitles.filter(isPresent);
}

function isCurrentTopicFullyResolved(
  sourceState: TabDetectionState,
  documents: TopicCompanionDocuments | null | undefined,
  subtitleCount: number,
): boolean {
  const hasLinkedPosts = Boolean(
    documents?.markdown &&
    sourceState.pageUrl &&
    markdownHasSupplementaryLinkedPost(documents.markdown, sourceState.pageUrl),
  );

  return (
    !hasLinkedPosts &&
    (subtitleCount > 0 || isApiTrackPage(sourceState.pageUrl))
  );
}

export function createCurrentTopicSeedService({
  getState,
  resolveExtraSubtitle,
  uniqueSubtitles,
  extractFrameDocuments,
  storeDiscoveredTopic,
  storeDiscoveredTopicAndAdvance,
}: CurrentTopicSeedDependencies) {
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

    const currentIdx = currentTopicIndex(scan, sourceState);

    if (currentIdx < 0) {
      return new Set();
    }

    const pageSubtitles = await collectCurrentPageSubtitles(
      sourceTabId,
      sourceState,
      scan,
      currentIdx,
      resolveExtraSubtitle,
    );

    const mergedSubtitles = uniqueSubtitles([
      ...(activeStream.subtitles || []),
      ...(sourceState.subtitles || []),
      ...pageSubtitles,
    ]);

    const domDocuments = await extractFrameDocuments(sourceTabId);

    const documents = mergeTopicCompanionDocuments(
      mergeTopicCompanionDocuments(
        activeStream.documents,
        sourceState.documents,
      ),
      domDocuments,
    );

    const fullyResolved = isCurrentTopicFullyResolved(
      sourceState,
      documents,
      mergedSubtitles.length,
    );

    const storeTopic = fullyResolved
      ? storeDiscoveredTopicAndAdvance
      : storeDiscoveredTopic;

    await storeTopic(
      scanId,
      currentIdx,
      {
        ...activeStream,
        subtitles: mergedSubtitles,
        ...(documents ? { documents } : {}),
      },
    );

    return fullyResolved ? new Set([currentIdx]) : new Set();
  }

  return Object.freeze({ seedCurrentTopicFromTab });
}
