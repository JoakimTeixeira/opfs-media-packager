import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import { probeKey, stateKey } from "./session-keys.ts";
import type { WorkerTabProbeDependencies } from "./worker-tab-probe-types.ts";
import type {
  SubtitleCandidate,
  TrackProbeResult,
  TrackScan,
  WorkerTabProbe,
} from "./types.ts";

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
  async function fanoutDistinctUrlWorkers(
    tabId: number,
    probe: WorkerTabProbe,
    scan: TrackScan,
    remaining: number[],
    unresolvedLinks: Record<string, string>,
  ): Promise<number[]> {
    if (
      probe.isSidebarButtons ||
      isTrackPage(probe.trackUrl) ||
      probe.fanoutStarted ||
      remaining.length <= 1 ||
      probe.workerWindowId === null
    ) {
      return remaining;
    }

    const parallelCount = Math.min(workerTabConcurrency, remaining.length);

    const buckets = Array.from({ length: parallelCount }, (_slot, shard) =>
      remaining.filter(
        (_entry, position) => position % parallelCount === shard,
      ),
    );

    const tabsSet = activeScanWorkerTabs.get(probe.scanId) || new Set([tabId]);

    activeScanWorkerTabs.set(probe.scanId, tabsSet);
    const overflow: number[] = [];

    for (const shardQueue of buckets.slice(1)) {
      const shardFirstIndex = shardQueue[0];
      const shardTopic = scan.topics[shardFirstIndex];

      const shardLinkedUrl = safeMediaUrl(
        unresolvedLinks[String(shardFirstIndex)],
      );

      const extraTab = await chrome.tabs
        .create({
          windowId: probe.workerWindowId,
          url: shardLinkedUrl || shardTopic.url,
          active: false,
        })
        .catch(() => null);

      if (!extraTab?.id) {
        overflow.push(...shardQueue);
        continue;
      }

      tabsSet.add(extraTab.id);

      const shardProbe: WorkerTabProbe = Object.freeze({
        scanId: probe.scanId,
        workerWindowId: probe.workerWindowId,
        trackUrl: probe.trackUrl,
        unresolvedLinks,
        queue: shardQueue,
        queuePos: 0,
        topicIndex: shardFirstIndex,
        navigationIndex: null,
        topicTitle: shardTopic.fileTitle,
        topicSection: shardTopic.folderPath.at(-1) || "",
        linkedTitle: "",
        navigated: true,
        navigationStarted: false,
        followedLinkedVideo: Boolean(shardLinkedUrl),
        previousStreamKey: "",
        lastStreamKey: "",
        streamCaptured: false,
        hasSubtitles: false,
        pendingSubtitles: [],
        triedApiEscalation: true,
        fanoutStarted: true,
        isSidebarButtons: false,
      });

      await chrome.storage.session.set({
        [probeKey(extraTab.id)]: shardProbe,
      });

      await chrome.alarms.create(`track-probe:${extraTab.id}`, {
        when: Date.now() + 5000,
      });
    }

    return [...buckets[0], ...overflow];
  }

  /**
   * Dispatches navigation for the next topic in a minimized worker tab using
   * early returns so each branch stays flat and readable.
   */
  async function attachWorkerDomSubtitles(
    tabId: number,
    probe: WorkerTabProbe,
    scan: TrackScan,
  ): Promise<void> {
    if (!probe.streamCaptured || probe.hasSubtitles) {
      return;
    }

    const domSubtitles = externalRecord(
      await chrome.tabs
        .sendMessage(tabId, { type: "collect-page-subtitles" })
        .catch(() => null),
    );

    if (!Array.isArray(domSubtitles?.tracks) || !domSubtitles.tracks.length) {
      return;
    }

    const topicText = scan.topics[probe.topicIndex]?.fileTitle || "";
    const tab = await chrome.tabs.get(tabId).catch(() => null);

    const resolvedCandidates = await Promise.all(
      (domSubtitles.tracks as SubtitleCandidate[]).map((track) =>
        resolveExtraSubtitle(track, tab?.url || "", topicText, tabId),
      ),
    );

    const resolvedTracks = resolvedCandidates.filter(isPresent);

    if (resolvedTracks.length) {
      await storeProbeSubtitles(tabId, resolvedTracks);
    }
  }

  async function attachWorkerDomDocuments(
    tabId: number,
    probe: WorkerTabProbe,
    scan: TrackScan,
  ): Promise<void> {
    const existing = scan.discovered.find(
      (item) => item.topicIndex === probe.topicIndex,
    );

    if (existing?.documents) {
      return;
    }

    const domDocuments = await extractFrameDocuments(tabId);

    if (!domDocuments) {
      return;
    }

    if (existing) {
      await storeDiscoveredTopic(
        probe.scanId,
        probe.topicIndex,
        { ...existing, documents: domDocuments },
        false,
        { rejectDuplicateFromOtherTopic: true },
      );

      return;
    }

    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const topicUrl = scan.topics[probe.topicIndex]?.url || "";

    await storeDiscoveredTopic(
      probe.scanId,
      probe.topicIndex,
      documentsOnlyStream(
        probe.topicIndex,
        safeMediaUrl(tab?.url) || topicUrl,
        domDocuments,
      ),
      false,
      { rejectDuplicateFromOtherTopic: true },
    );
  }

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

    const scan = await getTrackScan(probe.scanId);

    if (scan?.status !== "scanning") {
      await closeWorker(tabId, probe.workerWindowId ?? null);

      return;
    }

    await attachWorkerDomSubtitles(tabId, probe, scan);
    await attachWorkerDomDocuments(tabId, probe, scan);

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
      ? { ...(probe.unresolvedLinks || {}), ...escalated.unresolvedLinks }
      : { ...(probe.unresolvedLinks || {}) };

    const remainingAfterApi = escalated.ok
      ? escalated.unresolvedIndices
      : queuedAfterCurrent;

    if (!remainingAfterApi.length) {
      const allWorkersDone = await finishWorkerTab(
        probe.scanId,
        tabId,
        probe.workerWindowId ?? null,
      );

      if (allWorkersDone) {
        await markTrackScanReady(probe.scanId);
      }

      return;
    }

    const ownedQueue = await fanoutDistinctUrlWorkers(
      tabId,
      probe,
      scan,
      remainingAfterApi,
      unresolvedLinks,
    );

    const nextTopicIndex = ownedQueue[0];
    const nextTopic = scan.topics[nextTopicIndex];
    const nextLinkedUrl = safeMediaUrl(unresolvedLinks[String(nextTopicIndex)]);
    const rawNextNavIndex = nextTopic.navigationIndex;

    const nextNavIndex =
      typeof rawNextNavIndex === "number" &&
      Number.isSafeInteger(rawNextNavIndex)
        ? rawNextNavIndex
        : null;

    const returningFromLinkedPage =
      Boolean(probe.followedLinkedVideo) &&
      probe.isSidebarButtons &&
      !nextLinkedUrl;

    await chrome.storage.session.set({
      [probeKey(tabId)]: Object.freeze({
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

  return Object.freeze({ advanceWorkerProbe });
}
