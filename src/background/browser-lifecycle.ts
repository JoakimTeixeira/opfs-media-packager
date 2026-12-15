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
  ensureMainWorldProbeInjected,
  triggerProbeNavigation,
  advanceWorkerProbe,
}: BrowserLifecycleDependencies): void {
  chrome.tabs.onRemoved.addListener(async (tabId) => {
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

    if (!isCurrentPage || isExtensionPage || !isTrackPage(nextUrl)) {
      return;
    }

    await ensureMainWorldProbeInjected(tabId);

    await chrome.tabs
      .sendMessage(tabId, { type: "collect-track-outline" }, { frameId: 0 })
      .catch(() => {});
  }

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (typeof changeInfo.url === "string" && changeInfo.url) {
      handleTabUrlChange(tabId, changeInfo.url).catch(() => {});
    }

    if (changeInfo.status === "complete") {
      triggerProbeNavigation(tabId).catch(() => {});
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
