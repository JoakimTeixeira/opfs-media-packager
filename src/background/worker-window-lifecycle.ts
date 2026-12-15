import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { probeKey, stateKey } from "./session-keys.ts";
import type { TrackScan, TrackTopic, WorkerTabProbe } from "./types.ts";

interface WorkerWindowLifecycleDependencies {
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly markTrackScanReady: (scanId: string) => Promise<TrackScan | null>;
  readonly activeScanWorkerTabs: Map<string, Set<number>>;
  readonly clearWorkerEarlyAdvance: (tabId: number) => void;
  readonly getTabProbe: (tabId: number) => Promise<WorkerTabProbe | null>;
}

export function createWorkerWindowLifecycle({
  getTrackScan,
  markTrackScanReady,
  activeScanWorkerTabs,
  clearWorkerEarlyAdvance,
  getTabProbe,
}: WorkerWindowLifecycleDependencies) {
  async function openMinimizedWorkerTab(startUrl: string): Promise<{
    readonly workerWindowId: number | null;
    readonly workerTabId: number;
  } | null> {
    // Chrome rejects state:"minimized" combined with focused:false; omit focused
    // so the popup opens strictly minimized without falling back to main tabs.
    const workerWindow = await chrome.windows
      ?.create?.({
        url: startUrl,
        type: "popup",
        state: "minimized",
      })
      .catch(() => null);

    if (workerWindow?.tabs?.[0]?.id !== undefined) {
      return Object.freeze({
        workerWindowId: workerWindow.id ?? null,
        workerTabId: workerWindow.tabs[0].id,
      });
    }

    return null;
  }

  /**
   * Opens ONE minimized popup window for topics that require live JS execution,
   * re-tries parallel API probing once page-track-probe.js loads, and otherwise
   * steps rapidly in-place with early-exit as soon as each stream arrives.
   */
  async function startMinimizedWorkerScan(
    scanId: string,
    unresolvedIndices: readonly number[],
    unresolvedLinks: Record<string, string> = {},
  ): Promise<void> {
    const scan = await getTrackScan(scanId);

    if (scan?.status !== "scanning" || !unresolvedIndices.length) {
      await markTrackScanReady(scanId);

      return;
    }

    const firstIndex = unresolvedIndices[0];
    const firstTopic = scan.topics[firstIndex];
    const firstLinkedUrl = safeMediaUrl(unresolvedLinks[String(firstIndex)]);

    const opened = await openMinimizedWorkerTab(
      firstLinkedUrl || firstTopic.url,
    );

    if (!opened) {
      await markTrackScanReady(scanId);

      return;
    }

    const { workerWindowId, workerTabId } = opened;

    const isSidebarButtons = scan.topics.some((item) =>
      Number.isSafeInteger(item.navigationIndex),
    );

    const rawNavIndex = firstTopic.navigationIndex;

    const navigationIndex =
      typeof rawNavIndex === "number" && Number.isSafeInteger(rawNavIndex)
        ? rawNavIndex
        : null;

    const needsNavigation =
      !firstLinkedUrl && navigationIndex !== null && navigationIndex >= 0;

    const initialProbe: WorkerTabProbe = Object.freeze({
      scanId,
      workerWindowId,
      trackUrl: scan.topics[0]?.url || firstTopic.url,
      unresolvedLinks,
      queue: unresolvedIndices,
      queuePos: 0,
      topicIndex: firstIndex,
      navigationIndex,
      topicTitle: firstTopic.fileTitle,
      topicSection: firstTopic.folderPath.at(-1) || "",
      linkedTitle: "",
      navigated: !needsNavigation,
      navigationStarted: false,
      followedLinkedVideo: Boolean(firstLinkedUrl),
      previousStreamKey: "",
      lastStreamKey: "",
      streamCaptured: false,
      hasSubtitles: false,
      pendingSubtitles: [],
      triedApiEscalation: Boolean(firstLinkedUrl),
      fanoutStarted: false,
      isSidebarButtons,
    });

    await chrome.storage.session.set({
      [probeKey(workerTabId)]: initialProbe,
    });

    const tabsSet = activeScanWorkerTabs.get(scanId) || new Set<number>();

    tabsSet.add(workerTabId);
    activeScanWorkerTabs.set(scanId, tabsSet);

    if (needsNavigation) {
      await chrome.alarms.create(`track-navigate:${workerTabId}`, {
        when: Date.now() + 1200,
      });
    }

    await chrome.alarms.create(`track-probe:${workerTabId}`, {
      when: Date.now() + (needsNavigation ? 10000 : 5500),
    });
  }

  async function closeWorkerContainer(
    tabId: number,
    workerWindowId: number | null,
  ): Promise<void> {
    if (workerWindowId !== null && chrome.windows?.remove) {
      await chrome.windows.remove(workerWindowId).catch(() => {});

      return;
    }

    await chrome.tabs.remove(tabId).catch(() => {});
  }

  async function finishWorkerTab(
    scanId: string,
    tabId: number,
    workerWindowId: number | null,
  ): Promise<boolean> {
    clearWorkerEarlyAdvance(tabId);
    await chrome.storage.session.remove(probeKey(tabId));
    const tabsSet = activeScanWorkerTabs.get(scanId);

    if (tabsSet) {
      tabsSet.delete(tabId);
    }

    if (tabsSet && tabsSet.size > 0) {
      await chrome.tabs.remove(tabId).catch(() => {});

      return false;
    }

    activeScanWorkerTabs.delete(scanId);
    await closeWorkerContainer(tabId, workerWindowId);

    return true;
  }

  async function closeWorker(
    tabId: number,
    workerWindowId: number | null,
  ): Promise<void> {
    clearWorkerEarlyAdvance(tabId);
    await chrome.storage.session.remove(probeKey(tabId));
    await closeWorkerContainer(tabId, workerWindowId);
  }

  async function triggerProbeNavigation(tabId: number): Promise<void> {
    const probe = await getTabProbe(tabId);

    if (
      !probe ||
      probe.navigated ||
      probe.navigationStarted ||
      (!Number.isSafeInteger(probe.navigationIndex) && !probe.topicTitle)
    ) {
      return;
    }

    await chrome.storage.session.set({
      [probeKey(tabId)]: { ...probe, navigationStarted: true },
    });

    const result = externalRecord(
      await chrome.tabs
        .sendMessage(tabId, {
          type: "navigate-track-sidebar",
          topicIndex: probe.navigationIndex,
          topicTitle: probe.topicTitle || "",
          topicSection: probe.topicSection || "",
        })
        .catch(() => null),
    );

    const latest = await getTabProbe(tabId);

    if (!latest) {
      return;
    }

    if (!result?.ok) {
      await chrome.storage.session.set({
        [probeKey(tabId)]: { ...latest, navigationStarted: false },
      });

      return;
    }

    await chrome.storage.session.set({
      [probeKey(tabId)]: { ...latest, navigated: true },
    });

    await chrome.storage.session.remove(stateKey(tabId));

    await chrome.alarms.create(`track-probe:${tabId}`, {
      when: Date.now() + 4000,
    });
  }

  async function tryFollowLinkedVideoInWorker(
    tabId: number,
    probe: WorkerTabProbe,
  ): Promise<boolean> {
    if (probe.streamCaptured || probe.followedLinkedVideo) {
      return false;
    }

    const linked = externalRecord(
      await chrome.tabs
        .sendMessage(tabId, { type: "find-linked-video-in-page" })
        .catch(() => null),
    );

    const linkedUrl = safeMediaUrl(linked?.url);

    if (!linkedUrl && !linked?.clicked) {
      return false;
    }

    await chrome.storage.session.set({
      [probeKey(tabId)]: Object.freeze({
        ...probe,
        followedLinkedVideo: true,
        linkedTitle: typeof linked?.title === "string" ? linked.title : "",
        navigated: true,
        pendingSubtitles: [],
        hasSubtitles: false,
        previousStreamKey: probe.lastStreamKey || probe.previousStreamKey || "",
      }),
    });

    await chrome.storage.session.remove(stateKey(tabId));

    if (linkedUrl) {
      await chrome.tabs.update(tabId, { url: linkedUrl }).catch(() => {});
    }

    await chrome.alarms.create(`track-probe:${tabId}`, {
      when: Date.now() + 5500,
    });

    return true;
  }

  /**
   * Fans out remaining distinct-URL topics across up to WORKER_TAB_CONCURRENCY
   * tabs inside the same minimized popup window. Returns the subset owned by the
   * calling worker tab.
   */

  async function dispatchNextWorkerStep(
    tabId: number,
    probe: WorkerTabProbe,
    nextTopic: TrackTopic,
    nextLinkedUrl: string | null,
    returningFromLinkedPage: boolean,
  ): Promise<void> {
    if (nextLinkedUrl) {
      await chrome.tabs.update(tabId, { url: nextLinkedUrl }).catch(() => {});

      await chrome.alarms.create(`track-probe:${tabId}`, {
        when: Date.now() + 5500,
      });

      return;
    }

    if (returningFromLinkedPage) {
      await chrome.tabs
        .update(tabId, { url: probe.trackUrl || nextTopic.url })
        .catch(() => {});

      await chrome.alarms.create(`track-navigate:${tabId}`, {
        when: Date.now() + 1500,
      });

      await chrome.alarms.create(`track-probe:${tabId}`, {
        when: Date.now() + 10000,
      });

      return;
    }

    if (probe.isSidebarButtons) {
      await triggerProbeNavigation(tabId);

      await chrome.alarms.create(`track-probe:${tabId}`, {
        when: Date.now() + 4500,
      });

      return;
    }

    await chrome.tabs.update(tabId, { url: nextTopic.url }).catch(() => {});

    await chrome.alarms.create(`track-probe:${tabId}`, {
      when: Date.now() + 8000,
    });
  }

  return Object.freeze({
    startMinimizedWorkerScan,
    finishWorkerTab,
    closeWorker,
    triggerProbeNavigation,
    tryFollowLinkedVideoInWorker,
    dispatchNextWorkerStep,
  });
}
