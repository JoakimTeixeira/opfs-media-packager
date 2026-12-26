import { uniqueSubtitles } from "./subtitle-resolver.ts";
import { resolveApiTrackBunnyPlayer } from "./api-track-bunny-player.ts";
import {
  isDuplicateDocumentsForOtherTopic,
  isMismatchedTopicMarkdownTitle,
} from "../lib/track/track-uniqueness.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import type {
  FinalizeHiddenFrameContext,
  HiddenFrameTopicOutcome,
  ProbedStream,
  SubtitleCandidate,
  SubtitleTrack,
  TrackProbeTopicStorage,
  TrackScan,
} from "./types.ts";

interface HiddenFrameFinalizerDependencies {
  readonly resolveEmbedPlayerStream?: (
    url: string,
    sourceUrl: string,
    subtitles: readonly SubtitleCandidate[],
    ruleId: number,
    title: string,
    sourceTabId: number,
  ) => Promise<ProbedStream | null>;
  readonly collectDomDirectVideoInFrame: (
    tabId: number,
    frameId: number,
  ) => Promise<string>;
  readonly buildProbedStream: (
    rawUrl: string,
    sourceUrl: string,
    subtitles: readonly SubtitleCandidate[],
    ruleId: number,
    fallbackText: string,
    sourceTabId: number,
  ) => Promise<ProbedStream | null>;
  readonly extractFrameDocuments: (
    tabId: number,
    frameId?: number,
  ) => Promise<TopicCompanionDocuments | undefined>;
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly storeDiscoveredTopic: TrackProbeTopicStorage["storeDiscoveredTopic"];
  readonly storeDiscoveredTopicAndAdvance: TrackProbeTopicStorage["storeDiscoveredTopicAndAdvance"];
  readonly documentsOnlyStream: (
    topicIndex: number,
    sourceUrl: string,
    documents: TopicCompanionDocuments,
    linkedTitle?: string,
  ) => ProbedStream;
  readonly fetchFramePageHeading: (
    tabId: number,
    frameId: number,
    isLinkedVideo: boolean,
  ) => Promise<string>;
  readonly findLinkedVideoInFrame: (
    tabId: number,
    frameId: number,
  ) => Promise<string>;
  readonly incrementCheckedTopicCount: (
    scanId: string,
  ) => Promise<TrackScan | null>;
  readonly collectFrameDomSubtitles: (
    tabId: number,
    frameId: number,
    sourceUrl: string,
    topicTitle: string,
  ) => Promise<SubtitleTrack[]>;
}

async function resolveHiddenFramePlayer(
  context: FinalizeHiddenFrameContext,
  stream: ProbedStream,
  subtitles: readonly SubtitleTrack[],
  resolvePlayer: HiddenFrameFinalizerDependencies["resolveEmbedPlayerStream"],
): Promise<ProbedStream | null> {
  if (subtitles.length || !resolvePlayer) {
    return null;
  }

  const playerUrl = await resolveApiTrackBunnyPlayer(
    stream.url,
    context.targetUrl,
    context.sourceTabId,
    context.frameId,
  );

  if (!playerUrl) {
    return null;
  }

  return resolvePlayer(
    playerUrl,
    context.targetUrl,
    [],
    context.slotRuleId,
    context.item.fileTitle,
    context.sourceTabId,
  ).catch(() => null);
}

function hasInvalidFrameDocuments(
  context: FinalizeHiddenFrameContext,
  documents: TopicCompanionDocuments | undefined,
  scan: TrackScan | null,
): boolean {
  if (!documents) {
    return false;
  }

  const duplicateDocumentsFromOtherTopic =
    scan !== null &&
    isDuplicateDocumentsForOtherTopic(
      scan.discovered,
      context.topicIndex,
      documents,
    );

  const mismatchedDocumentsForTopic =
    !context.linkedPostMode &&
    !context.isLinkedVideo &&
    isMismatchedTopicMarkdownTitle(context.item.fileTitle, documents);

  return duplicateDocumentsFromOtherTopic || mismatchedDocumentsForTopic;
}

export function createHiddenFrameFinalizer(
  dependencies: HiddenFrameFinalizerDependencies,
) {
  const {
    collectDomDirectVideoInFrame,
    buildProbedStream,
    extractFrameDocuments,
    getTrackScan,
    storeDiscoveredTopic,
    storeDiscoveredTopicAndAdvance,
    documentsOnlyStream,
    fetchFramePageHeading,
    findLinkedVideoInFrame,
    incrementCheckedTopicCount,
    collectFrameDomSubtitles,
    resolveEmbedPlayerStream,
  } = dependencies;

  async function finalizeDirectVideoIfAvailable(
    context: FinalizeHiddenFrameContext,
  ): Promise<HiddenFrameTopicOutcome | null> {
    const directVideoUrl = await collectDomDirectVideoInFrame(
      context.sourceTabId,
      context.frameId,
    );

    if (!directVideoUrl) {
      return null;
    }

    const builtDirect = await buildProbedStream(
      directVideoUrl,
      context.targetUrl,
      context.subtitles,
      context.slotRuleId,
      context.item.fileTitle,
      context.sourceTabId,
    );

    if (
      !builtDirect ||
      (context.previousStreamKey &&
        builtDirect.key === context.previousStreamKey) ||
      context.excludedStreamKeys?.has(builtDirect.key)
    ) {
      return null;
    }

    return finalizeHiddenFrameTopic({
      ...context,
      capturedStream: builtDirect,
    });
  }

  async function validFrameDocuments(
    context: FinalizeHiddenFrameContext,
  ): Promise<TopicCompanionDocuments | null> {
    const documents = await extractFrameDocuments(
      context.sourceTabId,
      context.frameId,
    );

    if (!documents) {
      return null;
    }

    const scan = await getTrackScan(context.scanId);

    return hasInvalidFrameDocuments(context, documents, scan)
      ? null
      : documents;
  }

  async function storeFrameDocumentsOnlyStream(
    context: FinalizeHiddenFrameContext,
    documents: TopicCompanionDocuments,
    linkedTitle: string,
  ): Promise<void> {
    await storeDiscoveredTopic(
      context.scanId,
      context.topicIndex,
      documentsOnlyStream(
        context.topicIndex,
        context.targetUrl,
        documents,
        linkedTitle,
      ),
      {
        appendDistinctVideo: Boolean(context.appendDistinctVideo),
        linkedPostMode: Boolean(context.linkedPostMode),
        rejectDuplicateFromOtherTopic: true,
      },
    );
  }

  async function findLinkedFrameUrl(
    context: FinalizeHiddenFrameContext,
  ): Promise<string> {
    if (context.isLinkedVideo) {
      return "";
    }

    return findLinkedVideoInFrame(context.sourceTabId, context.frameId);
  }

  async function finalizeMissingStreamHiddenFrame(
    context: FinalizeHiddenFrameContext,
  ): Promise<HiddenFrameTopicOutcome> {
    const directVideoOutcome = await finalizeDirectVideoIfAvailable(context);

    if (directVideoOutcome) {
      return directVideoOutcome;
    }

    const validatedDocuments = await validFrameDocuments(context);

    const linkedTitle = await fetchFramePageHeading(
      context.sourceTabId,
      context.frameId,
      context.isLinkedVideo,
    );

    if (validatedDocuments) {
      await storeFrameDocumentsOnlyStream(
        context,
        validatedDocuments,
        linkedTitle,
      );
    }

    const linkedUrl = await findLinkedFrameUrl(context);

    if (linkedUrl) {
      return Object.freeze({
        captured: false,
        streamKey: context.previousStreamKey,
        linkedUrl,
      });
    }

    if (!context.deferCountChecked) {
      await incrementCheckedTopicCount(context.scanId);
    }

    return Object.freeze({
      captured: Boolean(validatedDocuments),
      streamKey: context.previousStreamKey,
    });
  }

  /**
   * Persists a hidden-frame observation result (or increments checked count on
   * non-video items) and releases its per-worker DNR authorization rule.
   */
  async function finalizeHiddenFrameTopic(
    context: FinalizeHiddenFrameContext,
  ): Promise<HiddenFrameTopicOutcome> {
    chrome.declarativeNetRequest
      .updateSessionRules({ removeRuleIds: [context.slotRuleId] })
      .catch(() => {});

    if (!context.capturedStream) {
      return finalizeMissingStreamHiddenFrame(context);
    }

    const fallbackDomTracks = context.subtitles.length
      ? []
      : await collectFrameDomSubtitles(
          context.sourceTabId,
          context.frameId,
          context.targetUrl,
          context.item.fileTitle,
        );

    const linkedTitle = await fetchFramePageHeading(
      context.sourceTabId,
      context.frameId,
      context.isLinkedVideo,
    );

    const documents =
      context.capturedStream.documents ||
      (await extractFrameDocuments(context.sourceTabId, context.frameId));

    const mergedSubtitles = uniqueSubtitles([
      ...(context.capturedStream.subtitles || []),
      ...context.subtitles,
      ...fallbackDomTracks,
    ]);

    const playerStream = await resolveHiddenFramePlayer(
      context,
      context.capturedStream,
      mergedSubtitles,
      resolveEmbedPlayerStream,
    );

    const storeTopic = context.deferCountChecked
      ? storeDiscoveredTopic
      : storeDiscoveredTopicAndAdvance;

    await storeTopic(
      context.scanId,
      context.topicIndex,
      {
        ...context.capturedStream,
        ...(playerStream?.embedUrl ? { embedUrl: playerStream.embedUrl } : {}),
        subtitles: uniqueSubtitles([
          ...mergedSubtitles,
          ...(playerStream?.subtitles || []),
        ]),
        ...(linkedTitle ? { linkedTitle } : {}),
        ...(documents ? { documents } : {}),
      },
      {
        appendDistinctVideo: Boolean(context.appendDistinctVideo),
        linkedPostMode: Boolean(context.linkedPostMode),
        rejectDuplicateFromOtherTopic: true,
      },
    );

    return Object.freeze({
      captured: true,
      streamKey: context.capturedStream.key,
    });
  }

  return Object.freeze({ finalizeHiddenFrameTopic });
}
