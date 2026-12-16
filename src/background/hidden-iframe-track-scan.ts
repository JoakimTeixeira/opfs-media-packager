import {
  completeEscalatedHiddenIframeScan,
  prepareInitialHiddenIframeRun,
  type HiddenIframeTrackScanDependencies,
} from "./hidden-iframe-track-scan-stages.ts";
import type { HiddenIframeScanResult, TrackScan } from "./types.ts";

export function createHiddenIframeTrackScan(
  dependencies: HiddenIframeTrackScanDependencies,
) {
  async function runHiddenIframeScan(
    scanId: string,
    sourceTabId: number,
    scan: TrackScan,
    remaining: number[],
    unresolvedLinks: Record<string, string>,
    unresolvedLinkLists: Record<string, readonly string[]> = {},
  ): Promise<HiddenIframeScanResult> {
    const prepared = await prepareInitialHiddenIframeRun(
      dependencies,
      scanId,
      sourceTabId,
      scan,
      remaining,
      unresolvedLinks,
      unresolvedLinkLists,
    );

    if (!prepared) {
      return Object.freeze({ remaining, unresolvedLinks });
    }

    const context = prepared;

    const firstLinked = await dependencies.resolveFirstHiddenFrameLinkedVideo({
      scanId,
      sourceTabId,
      sourceOrigin: context.sourceOrigin,
      topicIndex: context.firstIndex,
      item: scan.topics[context.firstIndex],
      outcome: context.firstRun.outcome,
      remainingLinkedUrls: context.remainingFirstLinks,
      previousStreamKey: context.initialSeededKey,
    });

    const firstWasLinked = Boolean(context.firstLinkedUrl);

    if (firstWasLinked) {
      await dependencies.closeHiddenProbeFrameInTab(
        sourceTabId,
        context.firstRun.frame.probeId,
      );
    }

    const afterFirst = context.initialPartition.sameOrigin.slice(1);

    const escalated = await dependencies.escalateHiddenTrackProbe(
      scanId,
      sourceTabId,
      context.firstRun.frame.frameId,
      afterFirst,
      firstWasLinked,
    );

    return completeEscalatedHiddenIframeScan(dependencies, {
      ...context,
      firstLinked,
      escalated,
      afterFirst,
      firstWasLinked,
    });
  }

  return Object.freeze({ runHiddenIframeScan });
}
