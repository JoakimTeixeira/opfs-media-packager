import type {
  HiddenIframeScanResult,
  OpenHiddenIframeOptions,
  TrackScan,
  HiddenFrameHandle,
  HiddenFrameTopicOutcome,
  TrackProbeResult,
} from "./types.ts";

interface HiddenIframeTrackScanDependencies {
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly originOfUrl: (rawUrl: string) => string;
  readonly partitionSameOriginTopics: (
    scan: TrackScan,
    topicIndices: readonly number[],
    unresolvedLinks: Readonly<Record<string, string>>,
    sourceOrigin: string,
  ) => { readonly sameOrigin: number[]; readonly crossOrigin: number[] };
  readonly resolveTopicLinkedUrls: (
    unresolvedLinks: Readonly<Record<string, string>>,
    unresolvedLinkLists: Readonly<Record<string, readonly string[]>>,
    topicIndex: number,
    topicUrl: string,
  ) => readonly string[];
  readonly openAndObserveHiddenIframe: (
    options: OpenHiddenIframeOptions,
  ) => Promise<{
    readonly frame: HiddenFrameHandle;
    readonly outcome: HiddenFrameTopicOutcome;
  } | null>;
  readonly resolveFirstHiddenFrameLinkedVideo: (options: {
    readonly scanId: string;
    readonly sourceTabId: number;
    readonly sourceOrigin: string;
    readonly topicIndex: number;
    readonly item: TrackScan["topics"][number];
    readonly outcome: HiddenFrameTopicOutcome;
    readonly remainingLinkedUrls: readonly string[];
    readonly previousStreamKey: string;
  }) => Promise<{
    readonly links: Record<string, string>;
    readonly crossOrigin: number[];
  }>;
  readonly closeHiddenProbeFrameInTab: (
    tabId: number,
    probeId: string,
  ) => Promise<void>;
  readonly escalateHiddenTrackProbe: (
    scanId: string,
    sourceTabId: number,
    frameId: number,
    topicIndices: readonly number[],
    wasLinked: boolean,
  ) => Promise<TrackProbeResult>;
  readonly mergeEscalatedProbeLinks: (
    unresolvedLinks: Record<string, string>,
    unresolvedLinkLists: Record<string, readonly string[]>,
    firstLinks: Record<string, string>,
    result: TrackProbeResult,
  ) => {
    readonly mergedLinks: Record<string, string>;
    readonly mergedLinkLists: Record<string, readonly string[]>;
  };
  readonly releaseReusableFirstFrame: (
    sourceTabId: number,
    probeId: string,
    wasLinked: boolean,
  ) => Promise<void>;
  readonly stepSidebarAndLinkedTopics: (options: {
    readonly scanId: string;
    readonly sourceTabId: number;
    readonly sourceOrigin: string;
    readonly trackPageUrl: string;
    readonly scan: TrackScan;
    readonly topicIndices: readonly number[];
    readonly unresolvedLinks: Record<string, string>;
    readonly unresolvedLinkLists: Record<string, readonly string[]>;
    readonly reusableTrackFrame: HiddenFrameHandle | null;
    readonly initialStreamKey: string;
    readonly seededTrackKey: string;
  }) => Promise<{
    readonly crossOrigin: number[];
    readonly discoveredLinks: Record<string, string>;
  }>;
  readonly runParallelHiddenIframeQueue: (options: {
    readonly scanId: string;
    readonly sourceTabId: number;
    readonly scan: TrackScan;
    readonly topicIndices: readonly number[];
    readonly unresolvedLinks: Record<string, string>;
    readonly unresolvedLinkLists: Record<string, readonly string[]>;
  }) => Promise<void>;
}

export function createHiddenIframeTrackScan(
  dependencies: HiddenIframeTrackScanDependencies,
) {
  const {
    getTrackScan,
    originOfUrl,
    partitionSameOriginTopics,
    resolveTopicLinkedUrls,
    openAndObserveHiddenIframe,
    resolveFirstHiddenFrameLinkedVideo,
    closeHiddenProbeFrameInTab,
    escalateHiddenTrackProbe,
    mergeEscalatedProbeLinks,
    releaseReusableFirstFrame,
    stepSidebarAndLinkedTopics,
    runParallelHiddenIframeQueue,
  } = dependencies;

  async function runHiddenIframeScan(
    scanId: string,
    sourceTabId: number,
    scan: TrackScan,
    remaining: number[],
    unresolvedLinks: Record<string, string>,
    unresolvedLinkLists: Record<string, readonly string[]> = {},
  ): Promise<HiddenIframeScanResult> {
    const sourceTab = await chrome.tabs.get(sourceTabId).catch(() => null);
    const sourceOrigin = originOfUrl(sourceTab?.url || "");

    if (!sourceOrigin || !remaining.length) {
      return Object.freeze({ remaining, unresolvedLinks });
    }

    const initialPartition = partitionSameOriginTopics(
      scan,
      remaining,
      unresolvedLinks,
      sourceOrigin,
    );

    if (!initialPartition.sameOrigin.length) {
      return Object.freeze({ remaining, unresolvedLinks });
    }

    const firstIndex = initialPartition.sameOrigin[0];

    const firstLinks = resolveTopicLinkedUrls(
      unresolvedLinks,
      unresolvedLinkLists,
      firstIndex,
      scan.topics[firstIndex]?.url || "",
    );

    const firstLinkedUrl = firstLinks[0] || "";
    const remainingFirstLinks = firstLinks.slice(1);
    const latestScan = (await getTrackScan(scanId)) || scan;

    const isSidebarButtons = scan.topics.some((item) =>
      Number.isSafeInteger(item.navigationIndex),
    );

    const seededTrackKey = isSidebarButtons
      ? latestScan.discovered[0]?.key || ""
      : "";

    const initialSeededKey = firstLinkedUrl ? "" : seededTrackKey;

    const firstRun = await openAndObserveHiddenIframe({
      scanId,
      sourceTabId,
      topicIndex: firstIndex,
      item: scan.topics[firstIndex],
      targetUrl: firstLinkedUrl || scan.topics[firstIndex].url,
      isLinkedVideo: Boolean(firstLinkedUrl),
      navigateSidebar: !firstLinkedUrl,
      previousStreamKey: initialSeededKey,
      deferCountChecked: remainingFirstLinks.length > 0,
      appendDistinctVideo: Boolean(firstLinkedUrl),
      linkedPostMode: Boolean(firstLinkedUrl),
    });

    if (!firstRun) {
      return Object.freeze({ remaining, unresolvedLinks });
    }

    const firstLinked = await resolveFirstHiddenFrameLinkedVideo({
      scanId,
      sourceTabId,
      sourceOrigin,
      topicIndex: firstIndex,
      item: scan.topics[firstIndex],
      outcome: firstRun.outcome,
      remainingLinkedUrls: remainingFirstLinks,
      previousStreamKey: initialSeededKey,
    });

    const firstWasLinked = Boolean(firstLinkedUrl);

    if (firstWasLinked) {
      await closeHiddenProbeFrameInTab(sourceTabId, firstRun.frame.probeId);
    }

    const afterFirst = initialPartition.sameOrigin.slice(1);

    const escalated = await escalateHiddenTrackProbe(
      scanId,
      sourceTabId,
      firstRun.frame.frameId,
      afterFirst,
      firstWasLinked,
    );

    const { mergedLinks, mergedLinkLists } = mergeEscalatedProbeLinks(
      unresolvedLinks,
      unresolvedLinkLists,
      firstLinked.links,
      escalated,
    );

    if (escalated.rateLimited) {
      await releaseReusableFirstFrame(
        sourceTabId,
        firstRun.frame.probeId,
        firstWasLinked,
      );

      return Object.freeze({
        remaining: [],
        unresolvedLinks: mergedLinks,
        rateLimited: true,
      });
    }

    const stillRemaining = escalated.ok
      ? escalated.unresolvedIndices
      : afterFirst;

    const nextPartition = partitionSameOriginTopics(
      scan,
      stillRemaining,
      mergedLinks,
      sourceOrigin,
    );

    if (!nextPartition.sameOrigin.length) {
      await releaseReusableFirstFrame(
        sourceTabId,
        firstRun.frame.probeId,
        firstWasLinked,
      );

      return Object.freeze({
        remaining: [
          ...initialPartition.crossOrigin,
          ...firstLinked.crossOrigin,
          ...nextPartition.crossOrigin,
        ],
        unresolvedLinks: mergedLinks,
      });
    }

    if (isSidebarButtons) {
      const stepped = await stepSidebarAndLinkedTopics({
        scanId,
        sourceTabId,
        sourceOrigin,
        trackPageUrl: sourceTab?.url || scan.topics[0].url,
        scan,
        topicIndices: nextPartition.sameOrigin,
        unresolvedLinks: mergedLinks,
        unresolvedLinkLists: mergedLinkLists,
        reusableTrackFrame: firstWasLinked ? null : firstRun.frame,
        initialStreamKey: firstRun.outcome.streamKey,
        seededTrackKey,
      });

      return Object.freeze({
        remaining: [
          ...initialPartition.crossOrigin,
          ...firstLinked.crossOrigin,
          ...nextPartition.crossOrigin,
          ...stepped.crossOrigin,
        ],
        unresolvedLinks: { ...mergedLinks, ...stepped.discoveredLinks },
      });
    }

    await releaseReusableFirstFrame(
      sourceTabId,
      firstRun.frame.probeId,
      firstWasLinked,
    );

    await runParallelHiddenIframeQueue({
      scanId,
      sourceTabId,
      scan,
      topicIndices: nextPartition.sameOrigin,
      unresolvedLinks: mergedLinks,
      unresolvedLinkLists: mergedLinkLists,
    });

    return Object.freeze({
      remaining: [
        ...initialPartition.crossOrigin,
        ...firstLinked.crossOrigin,
        ...nextPartition.crossOrigin,
      ],
      unresolvedLinks: mergedLinks,
    });
  }

  return Object.freeze({ runHiddenIframeScan });
}
