import { requireElement } from "./lib/shared/dom.ts";
import { renderPopup } from "./popup/render.ts";
import type { PopupState, PopupUserSelection } from "./popup/types.ts";
import {
  DEFAULT_OUTPUT_FORMAT,
  DEFAULT_TRACK_DOWNLOAD_MODE,
  segmentConcurrencyOrDefault,
  trackDownloadModeOrDefault,
  outputFormatOrDefault,
} from "./lib/downloads/download-preferences.ts";
import { DEFAULT_SEGMENT_CONCURRENCY } from "./lib/downloads/segments.ts";
import { externalString } from "./lib/security/external-values.ts";

const POPUP_RETRY_AFTER_NAVIGATION_MS = 150;
const FIRST_POPUP_REFRESH_DELAY_MS = 400;
const SECOND_POPUP_REFRESH_DELAY_MS = 1500;
const SUCCESS_NOTICE_DURATION_MS = 2500;

const list = requireElement<HTMLElement>("#list");
const site = requireElement<HTMLElement>("#site");
const clear = requireElement<HTMLButtonElement>("#clear");
const popupStatus = requireElement<HTMLElement>("#popup-status");

const popupStatusState = {
  timer: null as ReturnType<typeof setTimeout> | null,
};

function announce(value: string): void {
  if (popupStatusState.timer !== null) {
    clearTimeout(popupStatusState.timer);
    popupStatusState.timer = null;
  }

  const trimmed = value.trim();

  if (!trimmed) {
    popupStatus.hidden = true;
    popupStatus.textContent = "";
    delete popupStatus.dataset.tone;

    return;
  }

  const isError = /could not|failed|error|interrupted/i.test(trimmed);

  popupStatus.textContent = trimmed;
  popupStatus.dataset.tone = isError ? "error" : "success";
  popupStatus.hidden = false;

  if (!isError) {
    popupStatusState.timer = setTimeout(() => {
      popupStatus.hidden = true;
      popupStatus.textContent = "";
      popupStatusState.timer = null;
    }, SUCCESS_NOTICE_DURATION_MS);
  }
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
  if (!tabId) {
    return;
  }

  popupRefresh.sequence += 1;

  const sequence = popupRefresh.sequence;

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

  if (sequence !== popupRefresh.sequence) {
    return;
  }

  if (!state) {
    setTimeout(() => {
      if (sequence === popupRefresh.sequence) {
        refreshPopup().catch(() => {});
      }
    }, POPUP_RETRY_AFTER_NAVIGATION_MS);

    return;
  }

  const legacyQualityPreference = externalString(settings.qualityPreference);

  // Earlier releases used the two names below. Save their value under the
  // current key after the popup reads it.
  const preferredQualityLabel =
    externalString(settings.preferredQualityLabel) ||
    externalString(settings.renditionPreference) ||
    legacyQualityPreference;

  if (
    !externalString(settings.preferredQualityLabel) &&
    preferredQualityLabel
  ) {
    chrome.storage.local
      .set({ preferredQualityLabel })
      .catch(() => announce("Could not save your quality preference."));
  }

  renderPopup(
    {
      ...state,
      pageUrl: state.pageUrl || initialPageUrl,
      preferredOutput: outputFormatOrDefault(settings.preferredOutput),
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

globalThis.addEventListener("error", () =>
  announce("Something interrupted the popup. Reopen it and try again."),
);

globalThis.addEventListener("unhandledrejection", () =>
  announce("Something interrupted the popup. Reopen it and try again."),
);

if (tabId) {
  await chrome.tabs
    .sendMessage(tabId, { type: "collect-page-detections" }, { frameId: 0 })
    .catch(() => {});

  await chrome.tabs
    .sendMessage(tabId, { type: "collect-track-outline" })
    .catch(() => {});

  await refreshPopup().catch(() =>
    announce("Could not load detected streams. Reopen the popup to retry."),
  );

  setTimeout(() => {
    refreshPopup().catch(() => {});
  }, FIRST_POPUP_REFRESH_DELAY_MS);

  setTimeout(() => {
    refreshPopup().catch(() => {});
  }, SECOND_POPUP_REFRESH_DELAY_MS);
}

if (tabId && chrome.tabs?.onUpdated?.addListener) {
  chrome.tabs.onUpdated.addListener((updatedTabId, changeInfo) => {
    if (
      updatedTabId === tabId &&
      (typeof changeInfo.url === "string" || changeInfo.status === "complete")
    ) {
      refreshPopup().catch(() => {});
    }
  });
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
  if (!tabId) {
    return;
  }

  await chrome.runtime.sendMessage({ type: "clear-detections", tabId });
  await refreshPopup();
});
