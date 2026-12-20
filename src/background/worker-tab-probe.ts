import { safeMediaUrl } from "../lib/security/security.ts";
import { probeKey, stateKey } from "./session-keys.ts";
import type { WorkerTabProbeDependencies } from "./worker-tab-probe-types.ts";
import type { TrackProbeResult, TrackScan, WorkerTabProbe } from "./types.ts";
import {
  attachWorkerDomDocuments,
  attachWorkerDomSubtitles,
} from "./worker-tab-probe-dom-attachments.ts";
import { fanoutDistinctUrlWorkers } from "./worker-tab-probe-fanout.ts";

function validNavigationIndex(value: number | undefined): number | null {
  return typeof value === "number" && Number.isSafeInteger(value)
    ? value
    : null;
}

function isReturningFromLinkedPage(
  probe: WorkerTabProbe,
  nextLinkedUrl: string | null,
): boolean {
  if (!probe.followedLinkedVideo || !probe.isSidebarButtons) {
    return false;
  }

  return !nextLinkedUrl;
}

interface NextWorkerProbeStateInput {
  readonly probe: WorkerTabProbe;
  readonly ownedQueue: number[];
  readonly nextTopicIndex: number;
  readonly nextTopic: TrackScan["topics"][number];
  readonly nextNavIndex: number | null;
  readonly nextLinkedUrl: string | null;
  readonly unresolvedLinks: Record<string, string>;
}

function nextWorkerProbeState({
  probe,
  ownedQueue,
  nextTopicIndex,
  nextTopic,
  nextNavIndex,
  nextLinkedUrl,
  unresolvedLinks,
}: NextWorkerProbeStateInput): WorkerTabProbe {
  return Object.freeze({
    ...probe,
    unresolvedLinks,
    queue: ownedQueue,
    queuePos: 0,
    topicIndex: nextTopicIndex,
    navigationIndex: nextNavIndex,
    topicTitle: nextTopic.fileTitle,
    topicSection: nextTopic.folderPath.at(-1) || "",
    linkedTitle: "",
    previousStreamKey: probe.lastStreamKey || probe.previousStreamKey || "",
    streamCaptured: false,
    hasSubtitles: false,
    pendingSubtitles: [],
    triedApiEscalation: true,
    fanoutStarted: true,
    followedLinkedVideo: Boolean(nextLinkedUrl),
    navigated: Boolean(nextLinkedUrl) || !probe.isSidebarButtons,
    navigationStarted: false,
  });
}

export function createWorkerTabProbe({
  activeScanWorkerTabs,
  workerTabConcurrency,
  getTabProbe,
  getTrackScan,
  clearWorkerEarlyAdvance,
  closeWorker,
  tryFollowLinkedVideoInWorker,
  incrementCheckedTopicCount,
  finishWorkerTab,
  markTrackScanReady,
  dispatchNextWorkerStep,
  resolveExtraSubtitle,
  storeProbeSubtitles,
  extractFrameDocuments,
  storeDiscoveredTopic,
  documentsOnlyStream,
  probeTrackTopicsInTab,
  isPresent,
}: WorkerTabProbeDependencies) {
  const domAttachmentServices = {
    resolveExtraSubtitle,
    storeProbeSubtitles,
    extractFrameDocuments,
    storeDiscoveredTopic,
    documentsOnlyStream,
    isPresent,
  };

  /**
   * Dispatches navigation for the next topic in a minimized worker tab using
   * early returns so each branch stays flat and readable.
   */
  async function escalateWorkerProbeQueue(
    tabId: number,
    probe: WorkerTabProbe,
    queuedAfterCurrent: number[],
  ): Promise<TrackProbeResult> {
    if (!queuedAfterCurrent.length || probe.triedApiEscalation) {
      return Object.freeze({
        ok: false,
        rateLimited: false,
        unresolvedIndices: queuedAfterCurrent,
        unresolvedLinks: {},
        unresolvedLinkLists: {},
      });
    }

    await chrome.storage.session.set({
      [probeKey(tabId)]: Object.freeze({
        ...probe,
        triedApiEscalation: true,
      }),
    });

    return probeTrackTopicsInTab(probe.scanId, tabId, queuedAfterCurrent);
  }

  async function activeWorkerScanForProbe(
    tabId: number,
    probe: WorkerTabProbe,
  ): Promise<TrackScan | null> {
    const scan = await getTrackScan(probe.scanId);

    if (scan?.status === "scanning") {
      return scan;
    }

    await closeWorker(tabId, probe.workerWindowId ?? null);

    return null;
  }

  async function markWorkerScanReadyWhenComplete(
    scanId: string,
    tabId: number,
    workerWindowId: number | null,
  ): Promise<void> {
    const allWorkersDone = await finishWorkerTab(scanId, tabId, workerWindowId);

    if (allWorkersDone) {
      await markTrackScanReady(scanId);
    }
  }

  async function advanceProbeToNextTopic(
    tabId: number,
    probe: WorkerTabProbe,
    scan: TrackScan,
    remainingAfterApi: number[],
    unresolvedLinks: Record<string, string>,
  ): Promise<void> {
    if (!remainingAfterApi.length) {
      await markWorkerScanReadyWhenComplete(
        probe.scanId,
        tabId,
        probe.workerWindowId ?? null,
      );

      return;
    }

    const ownedQueue = await fanoutDistinctUrlWorkers(
      activeScanWorkerTabs,
      workerTabConcurrency,
      tabId,
      probe,
      scan,
      remainingAfterApi,
      unresolvedLinks,
    );

    const nextTopicIndex = ownedQueue[0];
    const nextTopic = scan.topics[nextTopicIndex];
    const nextLinkedUrl = safeMediaUrl(unresolvedLinks[String(nextTopicIndex)]);
    const nextNavIndex = validNavigationIndex(nextTopic.navigationIndex);

    const returningFromLinkedPage = isReturningFromLinkedPage(
      probe,
      nextLinkedUrl,
    );

    await chrome.storage.session.set({
      [probeKey(tabId)]: nextWorkerProbeState({
        probe,
        ownedQueue,
        nextTopicIndex,
        nextTopic,
        nextNavIndex,
        nextLinkedUrl,
        unresolvedLinks,
      }),
    });

    await chrome.storage.session.remove(stateKey(tabId));

    await dispatchNextWorkerStep(
      tabId,
      probe,
      nextTopic,
      nextLinkedUrl,
      returningFromLinkedPage,
    );
  }

  /**
   * Advances a minimized worker tab to the next unresolved topic, escalating
   * back to parallel headless API probing after the first topic loads if the
   * track exposes a JSON API.
   */
  async function advanceWorkerProbe(tabId: number): Promise<void> {
    clearWorkerEarlyAdvance(tabId);
    const probe = await getTabProbe(tabId);

    if (!probe) {
      return;
    }

    const scan = await activeWorkerScanForProbe(tabId, probe);

    if (!scan) {
      return;
    }

    await attachWorkerDomSubtitles(tabId, probe, scan, domAttachmentServices);
    await attachWorkerDomDocuments(tabId, probe, scan, domAttachmentServices);

    if (await tryFollowLinkedVideoInWorker(tabId, probe)) {
      return;
    }

    await incrementCheckedTopicCount(probe.scanId);

    const queuedAfterCurrent = probe.queue.slice(probe.queuePos + 1);

    const escalated = await escalateWorkerProbeQueue(
      tabId,
      probe,
      queuedAfterCurrent,
    );

    const unresolvedLinks = escalated.ok
      ? { ...probe.unresolvedLinks, ...escalated.unresolvedLinks }
      : { ...probe.unresolvedLinks };

    const remainingAfterApi = escalated.ok
      ? escalated.unresolvedIndices
      : queuedAfterCurrent;

    await advanceProbeToNextTopic(
      tabId,
      probe,
      scan,
      remainingAfterApi,
      unresolvedLinks,
    );
  }

  return Object.freeze({ advanceWorkerProbe });
}
