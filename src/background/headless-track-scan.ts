import { validTabId } from "../lib/security/security.ts";
import type {
  TrackScan,
  TrackProbeResult,
  HiddenIframeScanResult,
} from "./types.ts";

interface HeadlessTrackScanDependencies {
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly seedCurrentTopicFromTab: (
    scanId: string,
    scan: TrackScan,
    sourceTabId: number | null,
  ) => Promise<Set<number>>;
  readonly probeTrackTopicsInTab: (
    scanId: string,
    tabId: number,
    topicIndices: readonly number[],
  ) => Promise<TrackProbeResult>;
  readonly markTrackScanReady: (
    scanId: string,
    rateLimited?: boolean,
  ) => Promise<TrackScan | null>;
  readonly runHiddenIframeScan: (
    scanId: string,
    sourceTabId: number,
    scan: TrackScan,
    remaining: number[],
    unresolvedLinks: Record<string, string>,
    unresolvedLinkLists?: Record<string, readonly string[]>,
  ) => Promise<HiddenIframeScanResult>;
  readonly startMinimizedWorkerScan: (
    scanId: string,
    remaining: readonly number[],
    unresolvedLinks: Readonly<Record<string, string>>,
  ) => Promise<void>;
}

export function createHeadlessTrackScan(
  dependencies: HeadlessTrackScanDependencies,
) {
  const {
    getTrackScan,
    seedCurrentTopicFromTab,
    probeTrackTopicsInTab,
    markTrackScanReady,
    runHiddenIframeScan,
    startMinimizedWorkerScan,
  } = dependencies;

  async function runHeadlessTrackScan(
    scanId: string,
    sourceTabId: number | null,
  ): Promise<void> {
    const scan = await getTrackScan(scanId);

    if (scan?.status !== "scanning") {
      return;
    }

    const resolved = await seedCurrentTopicFromTab(scanId, scan, sourceTabId);

    const initialRemaining = scan.topics
      .map((_, index) => index)
      .filter((index) => !resolved.has(index));

    const tier1Result =
      validTabId(sourceTabId) && initialRemaining.length > 0
        ? await probeTrackTopicsInTab(scanId, sourceTabId, initialRemaining)
        : {
            ok: false,
            rateLimited: false,
            unresolvedIndices: initialRemaining,
            unresolvedLinks: {},
            unresolvedLinkLists: {},
          };

    if (tier1Result.rateLimited) {
      await markTrackScanReady(scanId, true);

      return;
    }

    const afterTier1 = tier1Result.ok
      ? tier1Result.unresolvedIndices
      : initialRemaining;

    const linksAfterTier1 = tier1Result.ok ? tier1Result.unresolvedLinks : {};

    const linkListsAfterTier1 = tier1Result.ok
      ? tier1Result.unresolvedLinkLists
      : {};

    if (!afterTier1.length) {
      await markTrackScanReady(scanId);

      return;
    }

    // Tier 1.5: Invisible same-origin hidden iframes inside sourceTabId (0 tabs, 0 windows).
    const afterIframe = validTabId(sourceTabId)
      ? await runHiddenIframeScan(
          scanId,
          sourceTabId,
          scan,
          afterTier1,
          linksAfterTier1,
          linkListsAfterTier1,
        )
      : Object.freeze({
          remaining: afterTier1,
          unresolvedLinks: linksAfterTier1,
          rateLimited: false,
        });

    if (afterIframe.rateLimited) {
      await markTrackScanReady(scanId, true);

      return;
    }

    if (!afterIframe.remaining.length) {
      await markTrackScanReady(scanId);

      return;
    }

    // Tier 2: Minimized popup window only if framing was blocked or target is cross-origin.
    await startMinimizedWorkerScan(
      scanId,
      afterIframe.remaining,
      afterIframe.unresolvedLinks,
    );
  }

  return Object.freeze({ runHeadlessTrackScan });
}
