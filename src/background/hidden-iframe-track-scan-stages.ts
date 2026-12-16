import type {
  HiddenIframeScanResult,
  OpenHiddenIframeOptions,
  TrackScan,
  HiddenFrameHandle,
  HiddenFrameTopicOutcome,
  TrackProbeResult,
} from "./types.ts";

export interface HiddenIframeTrackScanDependencies {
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

type OpenedHiddenIframeRun = NonNullable<
  Awaited<
    ReturnType<HiddenIframeTrackScanDependencies["openAndObserveHiddenIframe"]>
  >
>;

interface InitialHiddenIframeRun {
  readonly scanId: string;
  readonly sourceTabId: number;
  readonly scan: TrackScan;
  readonly unresolvedLinks: Record<string, string>;
  readonly unresolvedLinkLists: Record<string, readonly string[]>;
  readonly sourceOrigin: string;
  readonly initialPartition: {
    readonly sameOrigin: number[];
    readonly crossOrigin: number[];
  };
  readonly firstIndex: number;
  readonly remainingFirstLinks: readonly string[];
  readonly firstRun: OpenedHiddenIframeRun;
  readonly initialStreamKey: string;
  readonly isSidebarButtons: boolean;
  readonly seededTrackKey: string;
  readonly initialSeededKey: string;
  readonly firstLinkedUrl: string;
  readonly trackPageUrl: string;
}

type EscalatedHiddenIframeRun = InitialHiddenIframeRun & {
  readonly firstLinked: Awaited<
    ReturnType<
      HiddenIframeTrackScanDependencies["resolveFirstHiddenFrameLinkedVideo"]
    >
  >;
  readonly escalated: TrackProbeResult;
  readonly afterFirst: readonly number[];
  readonly firstWasLinked: boolean;
};

function initialHiddenIframeSeed(
  scan: TrackScan,
  latestScan: TrackScan,
  firstLinkedUrl: string,
): Pick<
  InitialHiddenIframeRun,
  "isSidebarButtons" | "seededTrackKey" | "initialSeededKey"
> {
  const isSidebarButtons = scan.topics.some((item) =>
    Number.isSafeInteger(item.navigationIndex),
  );

  const seededTrackKey = isSidebarButtons
    ? latestScan.discovered[0]?.key || ""
    : "";

  const initialSeededKey = firstLinkedUrl ? "" : seededTrackKey;

  return { isSidebarButtons, seededTrackKey, initialSeededKey };
}

export async function prepareInitialHiddenIframeRun(
  dependencies: HiddenIframeTrackScanDependencies,
  scanId: string,
  sourceTabId: number,
  scan: TrackScan,
  remaining: readonly number[],
  unresolvedLinks: Record<string, string>,
  unresolvedLinkLists: Record<string, readonly string[]>,
): Promise<InitialHiddenIframeRun | null> {
  const sourceTab = await chrome.tabs.get(sourceTabId).catch(() => null);
  const sourceOrigin = dependencies.originOfUrl(sourceTab?.url || "");

  if (!sourceOrigin || !remaining.length) {
    return null;
  }

  const initialPartition = dependencies.partitionSameOriginTopics(
    scan,
    remaining,
    unresolvedLinks,
    sourceOrigin,
  );

  if (!initialPartition.sameOrigin.length) {
    return null;
  }

  const firstIndex = initialPartition.sameOrigin[0];

  const firstLinks = dependencies.resolveTopicLinkedUrls(
    unresolvedLinks,
    unresolvedLinkLists,
    firstIndex,
    scan.topics[firstIndex]?.url || "",
  );

  const firstLinkedUrl = firstLinks[0] || "";
  const remainingFirstLinks = firstLinks.slice(1);
  const latestScan = (await dependencies.getTrackScan(scanId)) || scan;

  const { isSidebarButtons, seededTrackKey, initialSeededKey } =
    initialHiddenIframeSeed(scan, latestScan, firstLinkedUrl);

  const firstRun = await dependencies.openAndObserveHiddenIframe({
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
    return null;
  }

  return {
    scanId,
    sourceTabId,
    scan,
    unresolvedLinks,
    unresolvedLinkLists,
    sourceOrigin,
    initialPartition,
    firstIndex,
    remainingFirstLinks,
    firstRun,
    initialStreamKey: firstRun.outcome.streamKey,
    isSidebarButtons,
    seededTrackKey,
    initialSeededKey,
    firstLinkedUrl,
    trackPageUrl: sourceTab?.url || scan.topics[0].url,
  };
}

export async function completeEscalatedHiddenIframeScan(
  dependencies: HiddenIframeTrackScanDependencies,
  options: EscalatedHiddenIframeRun,
): Promise<HiddenIframeScanResult> {
  const {
    scanId,
    sourceTabId,
    sourceOrigin,
    scan,
    unresolvedLinks,
    unresolvedLinkLists,
    initialPartition,
    firstLinked,
    escalated,
    afterFirst,
    firstRun,
    firstWasLinked,
    isSidebarButtons,
    trackPageUrl,
    initialStreamKey,
    seededTrackKey,
  } = options;

  const { mergedLinks, mergedLinkLists } =
    dependencies.mergeEscalatedProbeLinks(
      unresolvedLinks,
      unresolvedLinkLists,
      firstLinked.links,
      escalated,
    );

  if (escalated.rateLimited) {
    await dependencies.releaseReusableFirstFrame(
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

  const nextPartition = dependencies.partitionSameOriginTopics(
    scan,
    stillRemaining,
    mergedLinks,
    sourceOrigin,
  );

  if (!nextPartition.sameOrigin.length) {
    await dependencies.releaseReusableFirstFrame(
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
    const stepped = await dependencies.stepSidebarAndLinkedTopics({
      scanId,
      sourceTabId,
      sourceOrigin,
      trackPageUrl,
      scan,
      topicIndices: nextPartition.sameOrigin,
      unresolvedLinks: mergedLinks,
      unresolvedLinkLists: mergedLinkLists,
      reusableTrackFrame: firstWasLinked ? null : firstRun.frame,
      initialStreamKey,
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

  await dependencies.releaseReusableFirstFrame(
    sourceTabId,
    firstRun.frame.probeId,
    firstWasLinked,
  );

  await dependencies.runParallelHiddenIframeQueue({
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
