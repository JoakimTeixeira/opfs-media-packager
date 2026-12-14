import { renderPopup } from "./popup/render.ts";
import type { PopupState, PopupUserSelection } from "./popup/types.ts";
import {
  DEFAULT_OUTPUT_FORMAT,
  DEFAULT_TRACK_DOWNLOAD_MODE,
  segmentConcurrencyOrDefault,
  trackDownloadModeOrDefault,
} from "./lib/downloads/download-preferences.ts";
import { DEFAULT_SEGMENT_CONCURRENCY } from "./lib/downloads/segments.ts";

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (!element) throw new Error(`Missing required element: ${selector}`);

  return element;
}

const list = requireElement<HTMLElement>("#list");
const site = requireElement<HTMLElement>("#site");
const clear = requireElement<HTMLButtonElement>("#clear");
const popupStatus = requireElement<HTMLElement>("#popup-status");

function announce(value: string): void {
  popupStatus.textContent = value;
}

const userSelection: PopupUserSelection = {
  downloadMode: null,
  segmentConcurrency: null,
};

const [tab] = await chrome.tabs.query({
  active: true,
  lastFocusedWindow: true,
});

const tabId = tab?.id ?? null;
const initialPageUrl = tab?.url || "";
const popupRefresh = { sequence: 0 };

site.textContent = initialPageUrl
  ? new URL(initialPageUrl).host
  : "Current tab";

async function refreshPopup(): Promise<void> {
  if (!tabId) return;

  const sequence = ++popupRefresh.sequence;

  const [state, settings] = await Promise.all([
    chrome.runtime.sendMessage({
      type: "list-detections",
      tabId,
    }) as Promise<Partial<PopupState> | null>,
    chrome.storage.local.get({
      preferredOutput: DEFAULT_OUTPUT_FORMAT,
      trackDownloadMode: DEFAULT_TRACK_DOWNLOAD_MODE,
      segmentConcurrency: DEFAULT_SEGMENT_CONCURRENCY,
      preferredQualityLabel: "",
      renditionPreference: "",
      qualityPreference: "",
    }),
  ]);

  if (!state || sequence !== popupRefresh.sequence) return;

  const legacyQualityPreference = String(settings.qualityPreference || "");

  // Earlier releases used the two names below. Save their value under the
  // current key after the popup reads it.
  const preferredQualityLabel =
    String(settings.preferredQualityLabel || "") ||
    String(settings.renditionPreference || "") ||
    legacyQualityPreference;

  if (!settings.preferredQualityLabel && preferredQualityLabel) {
    chrome.storage.local.set({ preferredQualityLabel });
  }

  renderPopup(
    {
      ...state,
      pageUrl: state.pageUrl || initialPageUrl,
      preferredOutput: String(
        settings.preferredOutput || DEFAULT_OUTPUT_FORMAT,
      ),
      preferredDownloadMode:
        userSelection.downloadMode ??
        trackDownloadModeOrDefault(settings.trackDownloadMode),
      preferredSegmentConcurrency:
        userSelection.segmentConcurrency ??
        segmentConcurrencyOrDefault(settings.segmentConcurrency),
      preferredQualityLabel,
    },
    { list, site, initialPageUrl, tabId, userSelection, announce },
  );
}

window.addEventListener("error", () =>
  announce("Something interrupted the popup. Reopen it and try again."),
);

window.addEventListener("unhandledrejection", () =>
  announce("Something interrupted the popup. Reopen it and try again."),
);

if (tabId) {
  await chrome.tabs
    .sendMessage(tabId, { type: "collect-track-outline" })
    .catch(() => {});

  await refreshPopup().catch(() =>
    announce("Could not load detected streams. Reopen the popup to retry."),
  );

  setTimeout(() => {
    refreshPopup().catch(() => {});
  }, 400);

  setTimeout(() => {
    refreshPopup().catch(() => {});
  }, 1500);
}

if (tabId && chrome.storage.onChanged?.addListener) {
  const expectedOutlineKey = `track-outline:${tabId}`;
  const expectedStateKey = `detections:${tabId}`;

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (
      areaName === "session" &&
      (Object.hasOwn(changes, expectedOutlineKey) ||
        Object.hasOwn(changes, expectedStateKey))
    ) {
      refreshPopup().catch(() => {});
    }
  });
}

clear.addEventListener("click", async () => {
  if (!tabId) return;
  await chrome.runtime.sendMessage({ type: "clear-detections", tabId });
  await refreshPopup();
});
