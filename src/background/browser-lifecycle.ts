import { safeMediaUrl } from "../lib/security/security.ts";
import { isExtensionOwnedPageUrl } from "../lib/media/stream-collection.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import type { TabDetectionState, WorkerTabProbe } from "./types.ts";
import { outlineKey, probeKey, stateKey } from "./session-keys.ts";

interface BrowserLifecycleDependencies {
  readonly clearWorkerEarlyAdvance: (tabId: number) => void;
  readonly getTabProbe: (tabId: number) => Promise<WorkerTabProbe | null>;
  readonly enqueueDetection: <Value>(
    task: () => Promise<Value>,
  ) => Promise<Value>;
  readonly clearExtensionPageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<void>;
  readonly synchronizePageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<TabDetectionState>;
  readonly resetPageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<TabDetectionState>;
  readonly ensureMainWorldProbeInjected: (tabId: number) => Promise<boolean>;
  readonly triggerProbeNavigation: (tabId: number) => Promise<void>;
  readonly advanceWorkerProbe: (tabId: number) => Promise<void>;
}

export function registerBrowserLifecycle({
  clearWorkerEarlyAdvance,
  getTabProbe,
  enqueueDetection,
  clearExtensionPageState,
  synchronizePageState,
  resetPageState,
  ensureMainWorldProbeInjected,
  triggerProbeNavigation,
  advanceWorkerProbe,
}: BrowserLifecycleDependencies): void {
  // A URL change already synchronizes the page state. Chrome can also emit a
  // separate loading event for that same navigation after media is detected.
  const navigatingUrls = new Map<number, string>();

  chrome.tabs.onRemoved.addListener(async (tabId) => {
    navigatingUrls.delete(tabId);
    clearWorkerEarlyAdvance(tabId);

    await chrome.storage.session.remove([
      stateKey(tabId),
      outlineKey(tabId),
      probeKey(tabId),
    ]);
  });

  async function handleTabUrlChange(
    tabId: number,
    nextUrl: string,
  ): Promise<void> {
    const isExtensionPage = isExtensionOwnedPageUrl(
      nextUrl,
      chrome.runtime.getURL(""),
    );

    if (
      (!safeMediaUrl(nextUrl) && !isExtensionPage) ||
      Boolean(await getTabProbe(tabId))
    ) {
      return;
    }

    const isCurrentPage = await enqueueDetection(async () => {
      const currentTab = await chrome.tabs.get(tabId);

      if (currentTab.url !== nextUrl) {
        return false;
      }

      if (isExtensionPage) {
        await clearExtensionPageState(tabId, nextUrl);

        return true;
      }

      await synchronizePageState(tabId, nextUrl);

      return true;
    });

    if (!isCurrentPage || isExtensionPage) {
      return;
    }

    await refreshTrackPageDetections(tabId, nextUrl);
  }

  async function refreshTrackPageDetections(
    tabId: number,
    pageUrl: string,
  ): Promise<void> {
    if (!isTrackPage(pageUrl)) {
      return;
    }

    await ensureMainWorldProbeInjected(tabId);

    await chrome.tabs
      .sendMessage(tabId, { type: "collect-track-outline" }, { frameId: 0 })
      .catch(() => {});
  }

  async function handleTabReload(tabId: number, tabUrl: string): Promise<void> {
    if (await getTabProbe(tabId)) {
      return;
    }

    await enqueueDetection(async () => {
      const currentTab = await chrome.tabs.get(tabId).catch(() => null);
      const currentUrl = currentTab?.url || tabUrl;

      if (!currentUrl) {
        return;
      }

      if (isExtensionOwnedPageUrl(currentUrl, chrome.runtime.getURL(""))) {
        await clearExtensionPageState(tabId, currentUrl);

        return;
      }

      if (safeMediaUrl(currentUrl)) {
        await resetPageState(tabId, currentUrl);
      }
    });
  }

  async function handleTabLoadComplete(
    tabId: number,
    tabUrl: string,
  ): Promise<void> {
    await triggerProbeNavigation(tabId);

    if (tabUrl && safeMediaUrl(tabUrl) && !(await getTabProbe(tabId))) {
      await chrome.tabs
        .sendMessage(tabId, { type: "collect-page-detections" }, { frameId: 0 })
        .catch(() => {});
    }

    if (!tabUrl || !isTrackPage(tabUrl) || Boolean(await getTabProbe(tabId))) {
      return;
    }

    await refreshTrackPageDetections(tabId, tabUrl);
  }

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (typeof changeInfo.url === "string" && changeInfo.url) {
      navigatingUrls.delete(tabId);

      if (tab?.status === "loading" || changeInfo.status === "loading") {
        navigatingUrls.set(tabId, changeInfo.url);
      }

      handleTabUrlChange(tabId, changeInfo.url).catch(() => {});
    }

    if (
      changeInfo.status === "loading" &&
      !changeInfo.url &&
      navigatingUrls.get(tabId) !== tab?.url
    ) {
      handleTabReload(tabId, tab?.url || "").catch(() => {});
    }

    if (changeInfo.status === "complete") {
      navigatingUrls.delete(tabId);
      handleTabLoadComplete(tabId, tab?.url || "").catch(() => {});
    }
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    const navigationMatch = /^track-navigate:(\d+)$/.exec(alarm.name);

    if (navigationMatch) {
      triggerProbeNavigation(Number(navigationMatch[1])).catch(() => {});

      return;
    }

    const match = /^track-probe:(\d+)$/.exec(alarm.name);

    if (match) {
      advanceWorkerProbe(Number(match[1])).catch(() => {});
    }
  });
}
