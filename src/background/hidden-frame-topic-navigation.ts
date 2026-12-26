import { createIndexedQueue } from "../lib/shared/indexed-queue.ts";
import { externalRecord } from "../lib/security/external-values.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import { collectOtherTopicStreamKeys } from "../lib/track/track-uniqueness.ts";
import type {
  HiddenFrameHandle,
  HiddenFrameObservationOptions,
  HiddenFrameTopicOutcome,
  ProbeLinkedTopicVideo,
  ProbeLinkedTopicVideos,
  ResolveTopicLinkedUrls,
  OpenHiddenIframeOptions,
  ParallelHiddenIframeContext,
  StepSidebarTopicInput,
  StepSidebarTopicsContext,
  TrackScan,
} from "./types.ts";
import type { HiddenFrameObserver } from "./hidden-frame-observer.ts";
import {
  LINKED_TOPIC_STEP_PAUSE_MILLISECONDS,
  TRACK_TOPIC_STEP_PAUSE_MILLISECONDS,
} from "./track-scan-timing.ts";

interface HiddenFrameTopicNavigationDependencies {
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly createHiddenFrameObserver: (
    options: HiddenFrameObservationOptions,
  ) => HiddenFrameObserver;
  readonly incrementCheckedTopicCount: (
    scanId: string,
  ) => Promise<TrackScan | null>;
  readonly resolveTopicLinkedUrls: ResolveTopicLinkedUrls;
  readonly probeLinkedUrlInTempIframe: ProbeLinkedTopicVideo;
  readonly probeLinkedUrlsInHiddenFrames: ProbeLinkedTopicVideos;
  readonly openAndObserveHiddenIframe: (
    options: OpenHiddenIframeOptions,
  ) => Promise<{
    readonly frame: HiddenFrameHandle;
    readonly outcome: HiddenFrameTopicOutcome;
  } | null>;
  readonly closeHiddenProbeFrameInTab: (
    tabId: number,
    probeId: string,
  ) => Promise<void>;
  readonly pauseMs: (delayMs: number) => Promise<void>;
  readonly originOfUrl: (url: string) => string;
  readonly hiddenIframeConcurrency: number;
}

export function createHiddenFrameTopicNavigation({
  getTrackScan,
  createHiddenFrameObserver,
  incrementCheckedTopicCount,
  resolveTopicLinkedUrls,
  probeLinkedUrlInTempIframe,
  probeLinkedUrlsInHiddenFrames,
  openAndObserveHiddenIframe,
  closeHiddenProbeFrameInTab,
  pauseMs,
  originOfUrl,
  hiddenIframeConcurrency,
}: HiddenFrameTopicNavigationDependencies) {
  async function stepSidebarTopicInHiddenFrame(
    step: StepSidebarTopicInput,
  ): Promise<HiddenFrameTopicOutcome> {
    if (step.linkedUrls.length > 0) {
      const multi = await probeLinkedUrlsInHiddenFrames({
        scanId: step.scanId,
        sourceTabId: step.sourceTabId,
        sourceOrigin: step.sourceOrigin,
        topicIndex: step.topicIndex,
        item: step.item,
        linkedUrls: step.linkedUrls,
        previousStreamKey: step.previousStreamKey,
      });

      return Object.freeze({
        captured: !multi.crossOriginUrl,
        streamKey: multi.lastStreamKey,
        ...(multi.crossOriginUrl ? { linkedUrl: multi.crossOriginUrl } : {}),
      });
    }

    const scan = await getTrackScan(step.scanId);

    const excludedStreamKeys = scan
      ? collectOtherTopicStreamKeys(scan.discovered, step.topicIndex)
      : undefined;

    const observer = createHiddenFrameObserver({
      scanId: step.scanId,
      sourceTabId: step.sourceTabId,
      frameId: step.primaryFrame.frameId,
      topicIndex: step.topicIndex,
      item: step.item,
      targetUrl: step.item.url,
      isLinkedVideo: false,
      previousStreamKey: step.previousStreamKey,
      excludedStreamKeys,
    });

    const navResult = externalRecord(
      await chrome.tabs
        .sendMessage(
          step.sourceTabId,
          {
            type: "navigate-track-sidebar",
            topicIndex: step.item.navigationIndex,
            topicTitle: step.item.fileTitle,
            topicSection: step.item.folderPath.at(-1) || "",
          },
          { frameId: step.primaryFrame.frameId },
        )
        .catch(() => null),
    );

    if (navResult?.ok !== true) {
      observer.abort();
      await incrementCheckedTopicCount(step.scanId);

      return observer.promise;
    }

    const outcome = await observer.promise;

    if (!outcome.captured && outcome.linkedUrl) {
      return probeLinkedUrlInTempIframe({
        scanId: step.scanId,
        sourceTabId: step.sourceTabId,
        sourceOrigin: step.sourceOrigin,
        topicIndex: step.topicIndex,
        item: step.item,
        linkedUrl: outcome.linkedUrl,
        previousStreamKey: step.previousStreamKey,
        appendDistinctVideo: true,
        linkedPostMode: true,
      });
    }

    return outcome;
  }

  async function stepSidebarTopicsInHiddenFrame(
    context: StepSidebarTopicsContext,
  ): Promise<{
    readonly crossOrigin: number[];
    readonly discoveredLinks: Record<string, string>;
  }> {
    const cursor = { previousKey: context.initialStreamKey };
    const crossOrigin: number[] = [];
    const discoveredLinks: Record<string, string> = {};

    for (const [stepIndex, topicIndex] of context.topicIndices.entries()) {
      if (stepIndex > 0) {
        await pauseMs(LINKED_TOPIC_STEP_PAUSE_MILLISECONDS);
      }

      const item = context.scan.topics[topicIndex];

      const linkedUrls = resolveTopicLinkedUrls(
        context.unresolvedLinks,
        context.unresolvedLinkLists,
        topicIndex,
        item.url,
      );

      const outcome = await stepSidebarTopicInHiddenFrame({
        scanId: context.scanId,
        sourceTabId: context.sourceTabId,
        sourceOrigin: context.sourceOrigin,
        primaryFrame: context.primaryFrame,
        topicIndex,
        item,
        linkedUrls,
        previousStreamKey: cursor.previousKey,
      });

      if (!outcome.captured && outcome.linkedUrl) {
        crossOrigin.push(topicIndex);
        discoveredLinks[String(topicIndex)] = outcome.linkedUrl;
      }

      cursor.previousKey = outcome.streamKey;
    }

    return Object.freeze({ crossOrigin, discoveredLinks });
  }

  async function runParallelHiddenIframeQueue(
    context: ParallelHiddenIframeContext,
  ): Promise<void> {
    const queue = createIndexedQueue(context.topicIndices);
    const isTrack = isTrackPage(context.scan.topics[0]?.url || "");
    const concurrency = isTrack ? 1 : hiddenIframeConcurrency;

    const workerCount = Math.min(
      concurrency,
      Math.max(context.topicIndices.length, 1),
    );

    const firstTopicOrigin = originOfUrl(context.scan.topics[0]?.url || "");

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (queue.hasPending()) {
          const topicIndex = queue.take();

          if (topicIndex === undefined) {
            break;
          }

          const item = context.scan.topics[topicIndex];

          const linkedUrls = resolveTopicLinkedUrls(
            context.unresolvedLinks,
            context.unresolvedLinkLists,
            topicIndex,
            item.url,
          );

          if (linkedUrls.length > 0) {
            await probeLinkedUrlsInHiddenFrames({
              scanId: context.scanId,
              sourceTabId: context.sourceTabId,
              sourceOrigin: firstTopicOrigin || originOfUrl(item.url),
              topicIndex,
              item,
              linkedUrls,
              previousStreamKey: "",
            });

            if (isTrack && queue.hasPending()) {
              await pauseMs(TRACK_TOPIC_STEP_PAUSE_MILLISECONDS);
            }

            continue;
          }

          const result = await openAndObserveHiddenIframe({
            scanId: context.scanId,
            sourceTabId: context.sourceTabId,
            topicIndex,
            item,
            targetUrl: item.url,
            isLinkedVideo: false,
          });

          if (result) {
            await closeHiddenProbeFrameInTab(
              context.sourceTabId,
              result.frame.probeId,
            );
          }

          if (isTrack && queue.hasPending()) {
            await pauseMs(TRACK_TOPIC_STEP_PAUSE_MILLISECONDS);
          }
        }
      }),
    );
  }

  return Object.freeze({
    stepSidebarTopicsInHiddenFrame,
    runParallelHiddenIframeQueue,
  });
}
