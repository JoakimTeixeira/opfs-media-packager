import { runTrackProbeAttempt } from "./track-tab-probe-attempt.ts";
import type { TrackTabProbeDependencies } from "./track-tab-probe-types.ts";
import type { TrackProbeResult } from "./types.ts";
import { failedTrackProbeResult } from "./track-tab-probe-results.ts";

async function probeTrackTopicsInTab(
  dependencies: TrackTabProbeDependencies,
  scanId: string,
  tabId: number,
  topicIndices: readonly number[],
  frameId = 0,
  allowInjectRetry = true,
): Promise<TrackProbeResult> {
  if (!topicIndices.length) {
    return {
      ok: true,
      rateLimited: false,
      unresolvedIndices: [],
      unresolvedLinks: {},
      unresolvedLinkLists: {},
    };
  }

  const scan = await dependencies.getTrackScan(scanId);

  if (scan?.status !== "scanning") {
    return failedTrackProbeResult([]);
  }

  const tab = await chrome.tabs.get(tabId).catch(() => null);

  if (!tab?.url) {
    return failedTrackProbeResult(topicIndices);
  }

  const tabUrl = tab.url;

  const payload = topicIndices.map((topicIndex) => ({
    topicIndex,
    id: scan.topics[topicIndex].id,
    title: scan.topics[topicIndex].fileTitle,
    sectionTitle: scan.topics[topicIndex].folderPath.at(-1) || "",
    url: scan.topics[topicIndex].url,
  }));

  const attemptResult = await runTrackProbeAttempt(
    {
      dependencies,
      scan,
      scanId,
      tabId,
      frameId,
      topicIndices,
      tabUrl,
      payload,
    },
  );

  if (
    !attemptResult.ok &&
    attemptResult.needsInject &&
    allowInjectRetry &&
    frameId === 0
  ) {
    const injected = await dependencies.ensureMainWorldProbeInjected(tabId);

    if (injected) {
      return probeTrackTopicsInTab(
        dependencies,
        scanId,
        tabId,
        topicIndices,
        0,
        false,
      );
    }
  }

  return Object.freeze({
    ok: attemptResult.ok,
    rateLimited: Boolean(attemptResult.rateLimited),
    unresolvedIndices: attemptResult.unresolvedIndices,
    unresolvedLinks: attemptResult.unresolvedLinks,
    unresolvedLinkLists: attemptResult.unresolvedLinkLists,
  });
}

export function createTrackTabProbe(dependencies: TrackTabProbeDependencies) {
  return Object.freeze({
    probeTrackTopicsInTab: (
      scanId: string,
      tabId: number,
      topicIndices: readonly number[],
      frameId?: number,
      allowInjectRetry = true,
    ) =>
      probeTrackTopicsInTab(
        dependencies,
        scanId,
        tabId,
        topicIndices,
        frameId,
        allowInjectRetry,
      ),
  });
}
