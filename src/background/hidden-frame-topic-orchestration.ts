import type {
  HiddenFrameHandle,
  HiddenFrameTopicOutcome,
  ProbeLinkedTopicVideo,
  ProbeLinkedTopicVideos,
  ResolveTopicLinkedUrls,
  TrackProbeResult,
  TrackScan,
  TrackTopic,
  StepSidebarTopicsContext,
} from "./types.ts";
import { LINKED_TOPIC_STEP_PAUSE_MILLISECONDS } from "./track-scan-timing.ts";

interface HiddenFrameTopicOrchestrationDependencies {
  readonly resolveTopicLinkedUrls: ResolveTopicLinkedUrls;
  readonly probeLinkedUrlInTempIframe: ProbeLinkedTopicVideo;
  readonly probeLinkedUrlsInHiddenFrames: ProbeLinkedTopicVideos;
  readonly probeTrackTopicsInTab: (
    scanId: string,
    tabId: number,
    topicIndices: readonly number[],
    frameId?: number,
    allowInjectRetry?: boolean,
  ) => Promise<TrackProbeResult>;
  readonly stepSidebarTopicsInHiddenFrame: (
    context: StepSidebarTopicsContext,
  ) => Promise<{
    readonly crossOrigin: number[];
    readonly discoveredLinks: Record<string, string>;
  }>;
  readonly openHiddenProbeFrameInTab: (
    tabId: number,
    url: string,
  ) => Promise<HiddenFrameHandle | null>;
  readonly closeHiddenProbeFrameInTab: (
    tabId: number,
    probeId: string,
  ) => Promise<void>;
  readonly pauseMs: (delayMs: number) => Promise<void>;
}

export function createHiddenFrameTopicOrchestration({
  resolveTopicLinkedUrls,
  probeLinkedUrlInTempIframe,
  probeLinkedUrlsInHiddenFrames,
  probeTrackTopicsInTab,
  stepSidebarTopicsInHiddenFrame,
  openHiddenProbeFrameInTab,
  closeHiddenProbeFrameInTab,
  pauseMs,
}: HiddenFrameTopicOrchestrationDependencies) {
  async function resolveFirstHiddenFrameLinkedVideo(options: {
    readonly scanId: string;
    readonly sourceTabId: number;
    readonly sourceOrigin: string;
    readonly topicIndex: number;
    readonly item: TrackTopic;
    readonly outcome: HiddenFrameTopicOutcome;
    readonly remainingLinkedUrls: readonly string[];
    readonly previousStreamKey: string;
  }): Promise<{
    readonly crossOrigin: number[];
    readonly links: Record<string, string>;
  }> {
    if (options.remainingLinkedUrls.length > 0) {
      const multi = await probeLinkedUrlsInHiddenFrames({
        scanId: options.scanId,
        sourceTabId: options.sourceTabId,
        sourceOrigin: options.sourceOrigin,
        topicIndex: options.topicIndex,
        item: options.item,
        linkedUrls: options.remainingLinkedUrls,
        previousStreamKey: options.previousStreamKey,
      });

      if (multi.crossOriginUrl) {
        return Object.freeze({
          crossOrigin: [options.topicIndex],
          links: { [String(options.topicIndex)]: multi.crossOriginUrl },
        });
      }

      return Object.freeze({ crossOrigin: [], links: {} });
    }

    if (options.outcome.captured || !options.outcome.linkedUrl) {
      return Object.freeze({ crossOrigin: [], links: {} });
    }

    const linkedOutcome = await probeLinkedUrlInTempIframe({
      scanId: options.scanId,
      sourceTabId: options.sourceTabId,
      sourceOrigin: options.sourceOrigin,
      topicIndex: options.topicIndex,
      item: options.item,
      linkedUrl: options.outcome.linkedUrl,
      previousStreamKey: options.previousStreamKey,
      appendDistinctVideo: true,
      linkedPostMode: true,
    });

    if (!linkedOutcome.captured && linkedOutcome.linkedUrl) {
      return Object.freeze({
        crossOrigin: [options.topicIndex],
        links: { [String(options.topicIndex)]: linkedOutcome.linkedUrl },
      });
    }

    return Object.freeze({ crossOrigin: [], links: {} });
  }

  async function escalateHiddenTrackProbe(
    scanId: string,
    sourceTabId: number,
    frameId: number,
    afterFirst: readonly number[],
    firstWasLinkedPost: boolean,
  ): Promise<TrackProbeResult> {
    if (!afterFirst.length || firstWasLinkedPost) {
      return Object.freeze({
        ok: !firstWasLinkedPost,
        rateLimited: false,
        unresolvedIndices: firstWasLinkedPost ? [...afterFirst] : [],
        unresolvedLinks: {},
        unresolvedLinkLists: {},
      });
    }

    return probeTrackTopicsInTab(
      scanId,
      sourceTabId,
      afterFirst,
      frameId,
      false,
    );
  }

  async function releaseReusableFirstFrame(
    sourceTabId: number,
    probeId: string,
    firstWasLinkedPost: boolean,
  ): Promise<void> {
    if (!firstWasLinkedPost) {
      await closeHiddenProbeFrameInTab(sourceTabId, probeId);
    }
  }

  function mergeEscalatedProbeLinks(
    unresolvedLinks: Readonly<Record<string, string>>,
    unresolvedLinkLists: Readonly<Record<string, readonly string[]>>,
    firstLinkedLinks: Readonly<Record<string, string>>,
    escalated: TrackProbeResult,
  ): {
    readonly mergedLinks: Record<string, string>;
    readonly mergedLinkLists: Record<string, readonly string[]>;
  } {
    return {
      mergedLinks: escalated.ok
        ? {
            ...unresolvedLinks,
            ...firstLinkedLinks,
            ...escalated.unresolvedLinks,
          }
        : { ...unresolvedLinks, ...firstLinkedLinks },
      mergedLinkLists: escalated.ok
        ? { ...unresolvedLinkLists, ...escalated.unresolvedLinkLists }
        : { ...unresolvedLinkLists },
    };
  }

  async function stepSidebarAndLinkedTopics(options: {
    readonly scanId: string;
    readonly sourceTabId: number;
    readonly sourceOrigin: string;
    readonly trackPageUrl: string;
    readonly scan: TrackScan;
    readonly topicIndices: readonly number[];
    readonly unresolvedLinks: Readonly<Record<string, string>>;
    readonly unresolvedLinkLists: Readonly<Record<string, readonly string[]>>;
    readonly reusableTrackFrame: HiddenFrameHandle | null;
    readonly initialStreamKey: string;
    readonly seededTrackKey: string;
  }): Promise<{
    readonly crossOrigin: number[];
    readonly discoveredLinks: Record<string, string>;
  }> {
    const crossOrigin: number[] = [];
    const discoveredLinks: Record<string, string> = {};
    const sidebarIndices: number[] = [];
    const linkedCursor = { count: 0 };

    for (const topicIndex of options.topicIndices) {
      const item = options.scan.topics[topicIndex];

      const linkedUrls = resolveTopicLinkedUrls(
        options.unresolvedLinks,
        options.unresolvedLinkLists,
        topicIndex,
        item.url,
      );

      if (!linkedUrls.length) {
        sidebarIndices.push(topicIndex);
        continue;
      }

      if (linkedCursor.count > 0) {
        await pauseMs(LINKED_TOPIC_STEP_PAUSE_MILLISECONDS);
      }

      linkedCursor.count += 1;

      const multi = await probeLinkedUrlsInHiddenFrames({
        scanId: options.scanId,
        sourceTabId: options.sourceTabId,
        sourceOrigin: options.sourceOrigin,
        topicIndex,
        item,
        linkedUrls,
        previousStreamKey: "",
      });

      if (multi.crossOriginUrl) {
        crossOrigin.push(topicIndex);
        discoveredLinks[String(topicIndex)] = multi.crossOriginUrl;
      }
    }

    if (!sidebarIndices.length) {
      if (options.reusableTrackFrame) {
        await closeHiddenProbeFrameInTab(
          options.sourceTabId,
          options.reusableTrackFrame.probeId,
        );
      }

      return Object.freeze({ crossOrigin, discoveredLinks });
    }

    const trackFrame =
      options.reusableTrackFrame ||
      (await openHiddenProbeFrameInTab(
        options.sourceTabId,
        options.trackPageUrl,
      ));

    if (!trackFrame) {
      return Object.freeze({
        crossOrigin: [...crossOrigin, ...sidebarIndices],
        discoveredLinks,
      });
    }

    const stepped = await stepSidebarTopicsInHiddenFrame({
      scanId: options.scanId,
      sourceTabId: options.sourceTabId,
      sourceOrigin: options.sourceOrigin,
      scan: options.scan,
      primaryFrame: trackFrame,
      topicIndices: sidebarIndices,
      unresolvedLinks: options.unresolvedLinks,
      unresolvedLinkLists: options.unresolvedLinkLists,
      initialStreamKey: options.reusableTrackFrame
        ? options.initialStreamKey
        : options.seededTrackKey,
    });

    await closeHiddenProbeFrameInTab(options.sourceTabId, trackFrame.probeId);

    return Object.freeze({
      crossOrigin: [...crossOrigin, ...stepped.crossOrigin],
      discoveredLinks: { ...discoveredLinks, ...stepped.discoveredLinks },
    });
  }

  return Object.freeze({
    resolveFirstHiddenFrameLinkedVideo,
    escalateHiddenTrackProbe,
    releaseReusableFirstFrame,
    mergeEscalatedProbeLinks,
    stepSidebarAndLinkedTopics,
  });
}
