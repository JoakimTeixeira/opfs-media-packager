import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { probeKey, stateKey } from "./session-keys.ts";
import {
  tryFollowLinkedVideoInWorker,
  WORKER_INITIAL_PROBE_DELAY_MS,
} from "./worker-window-lifecycle-helpers.ts";
import type { TrackScan, TrackTopic, WorkerTabProbe } from "./types.ts";

const WORKER_INITIAL_NAVIGATION_DELAY_MS = 1200;
const WORKER_NAVIGATION_PROBE_DELAY_MS = 4000;
const WORKER_LINKED_PAGE_NAVIGATION_DELAY_MS = 1500;
const WORKER_SIDEBAR_PROBE_DELAY_MS = 4500;
const WORKER_PAGE_LOAD_PROBE_DELAY_MS = 8000;

interface WorkerWindowLifecycleDependencies {
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly markTrackScanReady: (scanId: string) => Promise<TrackScan | null>;
  readonly activeScanWorkerTabs: Map<string, Set<number>>;
  readonly clearWorkerEarlyAdvance: (tabId: number) => void;
  readonly getTabProbe: (tabId: number) => Promise<WorkerTabProbe | null>;
}

async function finishWorkerTab(
  scanId: string,
  tabId: number,
  workerWindowId: number | null,
  dependencies: Pick<
    WorkerWindowLifecycleDependencies,
    "activeScanWorkerTabs" | "clearWorkerEarlyAdvance"
  >,
): Promise<boolean> {
  dependencies.clearWorkerEarlyAdvance(tabId);
  await chrome.storage.session.remove(probeKey(tabId));
  const tabsSet = dependencies.activeScanWorkerTabs.get(scanId);

  if (tabsSet) {
    tabsSet.delete(tabId);
  }

  if (tabsSet && tabsSet.size > 0) {
    await chrome.tabs.remove(tabId).catch(() => {});

    return false;
  }

  dependencies.activeScanWorkerTabs.delete(scanId);
  await closeWorkerContainer(tabId, workerWindowId);

  return true;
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

function workerScanStartDetails(
  scanId: string,
  scan: TrackScan,
  unresolvedIndices: readonly number[],
  unresolvedLinks: Readonly<Record<string, string>>,
  workerWindowId: number | null,
): {
  readonly probe: WorkerTabProbe;
  readonly firstLinkedUrl: string | null;
  readonly needsNavigation: boolean;
} {
  const firstIndex = unresolvedIndices[0];
  const firstTopic = scan.topics[firstIndex];
  const firstLinkedUrl = safeMediaUrl(unresolvedLinks[String(firstIndex)]);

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

  return {
    firstLinkedUrl,
    needsNavigation,
    probe: Object.freeze({
      scanId,
      workerWindowId,
      trackUrl: scan.trackUrl || scan.topics[0]?.url || firstTopic.url,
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
    }),
  };
}

async function dispatchNextWorkerStep(
  tabId: number,
  probe: WorkerTabProbe,
  nextTopic: TrackTopic,
  nextLinkedUrl: string | null,
  returningFromLinkedPage: boolean,
  triggerProbeNavigation: (tabId: number) => Promise<void>,
): Promise<void> {
  if (nextLinkedUrl) {
    await chrome.tabs.update(tabId, { url: nextLinkedUrl }).catch(() => {});

    await chrome.alarms.create(`track-probe:${tabId}`, {
      when: Date.now() + WORKER_INITIAL_PROBE_DELAY_MS,
    });

    return;
  }

  if (returningFromLinkedPage) {
    await chrome.tabs
      .update(tabId, { url: probe.trackUrl || nextTopic.url })
      .catch(() => {});

    await chrome.alarms.create(`track-navigate:${tabId}`, {
      when: Date.now() + WORKER_LINKED_PAGE_NAVIGATION_DELAY_MS,
    });

    await chrome.alarms.create(`track-probe:${tabId}`, {
      when: Date.now() + 10000,
    });

    return;
  }

  if (probe.isSidebarButtons) {
    await triggerProbeNavigation(tabId);

    await chrome.alarms.create(`track-probe:${tabId}`, {
      when: Date.now() + WORKER_SIDEBAR_PROBE_DELAY_MS,
    });

    return;
  }

  await chrome.tabs.update(tabId, { url: nextTopic.url }).catch(() => {});

  await chrome.alarms.create(`track-probe:${tabId}`, {
    when: Date.now() + WORKER_PAGE_LOAD_PROBE_DELAY_MS,
  });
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

    const { probe: initialProbe, needsNavigation } = workerScanStartDetails(
      scanId,
      scan,
      unresolvedIndices,
      unresolvedLinks,
      workerWindowId,
    );

    await chrome.storage.session.set({
      [probeKey(workerTabId)]: initialProbe,
    });

    const tabsSet = activeScanWorkerTabs.get(scanId) || new Set<number>();

    tabsSet.add(workerTabId);
    activeScanWorkerTabs.set(scanId, tabsSet);

    if (needsNavigation) {
      await chrome.alarms.create(`track-navigate:${workerTabId}`, {
        when: Date.now() + WORKER_INITIAL_NAVIGATION_DELAY_MS,
      });
    }

    await chrome.alarms.create(`track-probe:${workerTabId}`, {
      when:
        Date.now() + (needsNavigation ? 10000 : WORKER_INITIAL_PROBE_DELAY_MS),
    });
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

    if (!probe) {
      return;
    }

    if (probe.navigated || probe.navigationStarted) {
      return;
    }

    const hasNavigationTarget =
      Number.isSafeInteger(probe.navigationIndex) || Boolean(probe.topicTitle);

    if (!hasNavigationTarget) {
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
      when: Date.now() + WORKER_NAVIGATION_PROBE_DELAY_MS,
    });
  }

  /**
   * Fans out remaining distinct-URL topics across up to WORKER_TAB_CONCURRENCY
   * tabs inside the same minimized popup window. Returns the subset owned by the
   * calling worker tab.
   */

  return Object.freeze({
    startMinimizedWorkerScan,
    finishWorkerTab: (
      scanId: string,
      tabId: number,
      workerWindowId: number | null,
    ) =>
      finishWorkerTab(scanId, tabId, workerWindowId, {
        activeScanWorkerTabs,
        clearWorkerEarlyAdvance,
      }),
    closeWorker,
    triggerProbeNavigation,
    tryFollowLinkedVideoInWorker,
    dispatchNextWorkerStep: (
      tabId: number,
      probe: WorkerTabProbe,
      nextTopic: TrackTopic,
      nextLinkedUrl: string | null,
      returningFromLinkedPage: boolean,
    ) =>
      dispatchNextWorkerStep(
        tabId,
        probe,
        nextTopic,
        nextLinkedUrl,
        returningFromLinkedPage,
        triggerProbeNavigation,
      ),
  });
}
