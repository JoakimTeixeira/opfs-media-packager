import { uniqueSubtitles } from "./subtitle-resolver.ts";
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
  TrackScan,
} from "./types.ts";

interface HiddenFrameFinalizerDependencies {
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
  readonly storeDiscoveredTopic: (
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    countChecked?: boolean,
    options?: {
      readonly appendDistinctVideo?: boolean;
      readonly linkedPostMode?: boolean;
      readonly rejectDuplicateFromOtherTopic?: boolean;
    },
  ) => Promise<void>;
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

export function createHiddenFrameFinalizer(
  dependencies: HiddenFrameFinalizerDependencies,
) {
  const {
    collectDomDirectVideoInFrame,
    buildProbedStream,
    extractFrameDocuments,
    getTrackScan,
    storeDiscoveredTopic,
    documentsOnlyStream,
    fetchFramePageHeading,
    findLinkedVideoInFrame,
    incrementCheckedTopicCount,
    collectFrameDomSubtitles,
  } = dependencies;

  async function finalizeMissingStreamHiddenFrame(
    context: FinalizeHiddenFrameContext,
  ): Promise<HiddenFrameTopicOutcome> {
    const directVideoUrl = await collectDomDirectVideoInFrame(
      context.sourceTabId,
      context.frameId,
    );

    if (directVideoUrl) {
      const builtDirect = await buildProbedStream(
        directVideoUrl,
        context.targetUrl,
        context.subtitles,
        context.slotRuleId,
        context.item.fileTitle,
        context.sourceTabId,
      );

      if (
        builtDirect &&
        (!context.previousStreamKey ||
          builtDirect.key !== context.previousStreamKey) &&
        !context.excludedStreamKeys?.has(builtDirect.key)
      ) {
        return finalizeHiddenFrameTopic({
          ...context,
          capturedStream: builtDirect,
        });
      }
    }

    const domDocuments = await extractFrameDocuments(
      context.sourceTabId,
      context.frameId,
    );

    const scan = domDocuments ? await getTrackScan(context.scanId) : null;

    const invalidDomDocuments =
      Boolean(domDocuments) &&
      ((scan !== null &&
        isDuplicateDocumentsForOtherTopic(
          scan.discovered,
          context.topicIndex,
          domDocuments,
        )) ||
        (!context.linkedPostMode &&
          !context.isLinkedVideo &&
          isMismatchedTopicMarkdownTitle(
            context.item.fileTitle,
            domDocuments,
          )));

    const effectiveDocuments =
      domDocuments && !invalidDomDocuments ? domDocuments : null;

    const linkedTitle = await fetchFramePageHeading(
      context.sourceTabId,
      context.frameId,
      context.isLinkedVideo,
    );

    if (effectiveDocuments) {
      await storeDiscoveredTopic(
        context.scanId,
        context.topicIndex,
        documentsOnlyStream(
          context.topicIndex,
          context.targetUrl,
          effectiveDocuments,
          linkedTitle,
        ),
        false,
        {
          appendDistinctVideo: Boolean(context.appendDistinctVideo),
          linkedPostMode: Boolean(context.linkedPostMode),
          rejectDuplicateFromOtherTopic: true,
        },
      );
    }

    if (!context.isLinkedVideo) {
      const linkedUrl = await findLinkedVideoInFrame(
        context.sourceTabId,
        context.frameId,
      );

      if (linkedUrl) {
        return Object.freeze({
          captured: false,
          streamKey: context.previousStreamKey,
          linkedUrl,
        });
      }
    }

    if (!context.deferCountChecked) {
      await incrementCheckedTopicCount(context.scanId);
    }

    return Object.freeze({
      captured: Boolean(effectiveDocuments),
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

    await storeDiscoveredTopic(
      context.scanId,
      context.topicIndex,
      {
        ...context.capturedStream,
        subtitles: mergedSubtitles,
        ...(linkedTitle ? { linkedTitle } : {}),
        ...(documents ? { documents } : {}),
      },
      !context.deferCountChecked,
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
