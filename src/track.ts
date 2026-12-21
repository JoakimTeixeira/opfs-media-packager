import { requireElement } from "./lib/shared/dom.ts";
import {
  buildEmptyTopicState,
  buildResourceLegend,
  buildTopicRow,
  updateSelectionControls,
  type TrackTopicListContext,
} from "./track/topic-list.ts";
import {
  hasTopicVideo,
  selectableTopicsForScan,
  scanStatusCopy,
  selectedIndicesForScan,
  trackRenderSignature,
  type TrackScan,
} from "./track-view.ts";
import {
  TRACK_DOWNLOAD_MODE_OPTIONS,
  DEFAULT_TRACK_DOWNLOAD_MODE,
  DEFAULT_DOWNLOAD_PREFERENCES,
  OUTPUT_FORMAT_OPTIONS,
  SEGMENT_CONCURRENCY_OPTIONS,
  trackDownloadModeOrDefault,
  trackQualityPreferenceOrDefault,
  outputFormatOrDefault,
  renderPreferenceOptions,
  subtitleDownloadPreferenceOrDefault,
  type TrackDownloadMode,
} from "./lib/downloads/download-preferences.ts";
import {
  DEFAULT_SEGMENT_CONCURRENCY,
  clampConcurrency,
} from "./lib/downloads/segments.ts";
import { externalString } from "./lib/security/external-values.ts";

const TRACK_SCAN_REFRESH_DELAY_MS = 250;

const scanId = new URLSearchParams(location.search).get("scan");
const title = requireElement<HTMLElement>("#title");
const summary = requireElement<HTMLElement>("#summary");
const progressLabel = requireElement<HTMLElement>("#progress-label");
const progressCard = requireElement<HTMLElement>(".progress");
const progress = requireElement<HTMLProgressElement>("#progress");
const topicList = requireElement<HTMLElement>("#topics");

const trackDownloadMode = requireElement<HTMLSelectElement>(
  "#track-download-mode",
);

const format = requireElement<HTMLSelectElement>("#format");
const trackQuality = requireElement<HTMLSelectElement>("#track-quality");
const subtitleDownload = requireElement<HTMLSelectElement>("#subtitle-mode");

const segmentConcurrency = requireElement<HTMLSelectElement>(
  "#segment-concurrency",
);

const downloadAll = requireElement<HTMLButtonElement>("#download-all");
const selectionCount = document.querySelector<HTMLElement>("#selection-count");

const selectAllButton =
  document.querySelector<HTMLButtonElement>("#select-all");

const deselectAllButton =
  document.querySelector<HTMLButtonElement>("#deselect-all");

/** Indices explicitly unchecked by the user; all others are selected by default. */
const deselectedTopicIndices = new Set<number>();

const pageState: {
  latestScan: TrackScan | null;
  lastRenderedSignature: string;
} = {
  latestScan: null,
  lastRenderedSignature: "",
};

const topicListContext: TrackTopicListContext = {
  activeDownloadMode,
  deselectedTopicIndices,
  selectionCount,
  selectAllButton,
  deselectAllButton,
  downloadAll,
  latestScan: () => pageState.latestScan,
};

renderPreferenceOptions(trackDownloadMode, TRACK_DOWNLOAD_MODE_OPTIONS);
trackDownloadMode.value = DEFAULT_TRACK_DOWNLOAD_MODE;
renderPreferenceOptions(format, OUTPUT_FORMAT_OPTIONS);
renderPreferenceOptions(segmentConcurrency, SEGMENT_CONCURRENCY_OPTIONS);

function activeDownloadMode(): TrackDownloadMode {
  return trackDownloadModeOrDefault(trackDownloadMode.value);
}

function applyDownloadModeUi(): void {
  const documentsOnly = activeDownloadMode() === "documents";

  format.disabled = documentsOnly;
  trackQuality.disabled = documentsOnly;
  subtitleDownload.disabled = documentsOnly;
  segmentConcurrency.disabled = documentsOnly;
}

function render(scan: TrackScan): void {
  pageState.latestScan = scan;
  title.textContent = scan.title;
  const checked = Math.min(scan.nextTopicIndex, scan.topics.length);

  progress.max = Math.max(scan.topics.length, 1);
  progress.value = checked;
  const mode = activeDownloadMode();
  const selectable = selectableTopicsForScan(scan, mode);
  const selectableCount = selectable.length;
  const allHaveVideo = selectableCount > 0 && selectable.every(hasTopicVideo);

  const copy = scanStatusCopy(
    scan,
    checked,
    selectableCount,
    mode,
    allHaveVideo,
  );

  progressLabel.textContent = copy.progressText;
  summary.textContent = copy.summaryText;

  const readyState = scan.rateLimited ? "warning" : "ready";

  progressCard.dataset.state =
    scan.status === "ready" ? readyState : "scanning";

  applyDownloadModeUi();
  updateSelectionControls(scan, topicListContext);

  const sorted = [...scan.discovered].sort(
    (left, right) => left.topicIndex - right.topicIndex,
  );

  const signature = trackRenderSignature(mode, sorted);

  if (signature === pageState.lastRenderedSignature) {
    return;
  }

  pageState.lastRenderedSignature = signature;

  topicList.replaceChildren(
    ...(sorted.length
      ? [
          buildResourceLegend(),
          ...sorted.map((topic) =>
            buildTopicRow(topic, mode, topicListContext),
          ),
        ]
      : [buildEmptyTopicState(scan.status)]),
  );
}

function setTrackFailure(): void {
  progressCard.dataset.state = "error";

  summary.textContent =
    "Something interrupted the track scan view. Reload this tab or start a new scan from the source page.";
}

async function refresh(): Promise<void> {
  if (!scanId) {
    progressCard.dataset.state = "error";
    summary.textContent = "The track scan was not found.";

    return;
  }

  const response = (await chrome.runtime
    .sendMessage({
      type: "get-track-scan",
      scanId,
    })
    .catch(() => null)) as { scan?: TrackScan } | null;

  const scan = response?.scan;

  if (!scan) {
    progressCard.dataset.state = "error";

    summary.textContent =
      "The track scan expired. Start it again from the source page.";

    return;
  }

  render(scan);

  if (scan.status !== "ready") {
    setTimeout(() => {
      refresh().catch(setTrackFailure);
    }, TRACK_SCAN_REFRESH_DELAY_MS);
  }
}

function savePreferences(): void {
  chrome.storage.local
    .set({
      trackDownloadMode: trackDownloadMode.value,
      preferredOutput: format.value,
      trackQualityPreference: trackQuality.value,
      subtitleDownloadPreference: subtitleDownload.value,
      segmentConcurrency: Number(segmentConcurrency.value),
    })
    .catch(setTrackFailure);
}

for (const control of [
  trackDownloadMode,
  format,
  trackQuality,
  subtitleDownload,
  segmentConcurrency,
]) {
  control.addEventListener("change", savePreferences);
}

trackDownloadMode.addEventListener("change", () => {
  applyDownloadModeUi();

  if (pageState.latestScan) {
    render(pageState.latestScan);
  }
});

try {
  const {
    trackDownloadMode: savedTrackDownloadMode,
    preferredOutput,
    trackQualityPreference,
    batchQualityMode: legacyBatchQualityMode,
    subtitleDownloadPreference,
    segmentConcurrency: savedConcurrency,
  } = await chrome.storage.local.get({
    trackDownloadMode: DEFAULT_TRACK_DOWNLOAD_MODE,
    preferredOutput: DEFAULT_DOWNLOAD_PREFERENCES.outputFormat,
    trackQualityPreference: DEFAULT_DOWNLOAD_PREFERENCES.trackQualityPreference,
    batchQualityMode: DEFAULT_DOWNLOAD_PREFERENCES.trackQualityPreference,
    subtitleDownloadPreference:
      DEFAULT_DOWNLOAD_PREFERENCES.subtitleDownloadPreference,
    segmentConcurrency: DEFAULT_DOWNLOAD_PREFERENCES.segmentConcurrency,
  });

  // batchQualityMode is the saved key used by older releases.
  trackDownloadMode.value = trackDownloadModeOrDefault(savedTrackDownloadMode);

  format.value = outputFormatOrDefault(preferredOutput);

  trackQuality.value = trackQualityPreferenceOrDefault(
    externalString(trackQualityPreference) ||
      externalString(legacyBatchQualityMode),
  );

  subtitleDownload.value = subtitleDownloadPreferenceOrDefault(
    externalString(subtitleDownloadPreference),
  );

  segmentConcurrency.value = String(
    clampConcurrency(Number(savedConcurrency) || DEFAULT_SEGMENT_CONCURRENCY),
  );

  applyDownloadModeUi();

  if (pageState.latestScan) {
    render(pageState.latestScan);
  }
} catch {
  setTrackFailure();
}

selectAllButton?.addEventListener("click", () => {
  if (!pageState.latestScan) {
    return;
  }

  deselectedTopicIndices.clear();

  for (const checkbox of topicList.querySelectorAll<HTMLInputElement>(
    ".topic-select:not(:disabled)",
  )) {
    checkbox.checked = true;
    checkbox.closest("li")?.classList.remove("deselected");
  }

  updateSelectionControls(pageState.latestScan, topicListContext);
});

deselectAllButton?.addEventListener("click", () => {
  if (!pageState.latestScan) {
    return;
  }

  for (const topic of selectableTopicsForScan(
    pageState.latestScan,
    activeDownloadMode(),
  )) {
    deselectedTopicIndices.add(topic.topicIndex);
  }

  for (const checkbox of topicList.querySelectorAll<HTMLInputElement>(
    ".topic-select:not(:disabled)",
  )) {
    checkbox.checked = false;
    checkbox.closest("li")?.classList.add("deselected");
  }

  updateSelectionControls(pageState.latestScan, topicListContext);
});

downloadAll.addEventListener("click", async () => {
  if (!pageState.latestScan) {
    return;
  }

  const mode = activeDownloadMode();

  const selectedTopicIndices = selectedIndicesForScan(
    pageState.latestScan,
    mode,
    deselectedTopicIndices,
  );

  if (!selectedTopicIndices.length) {
    return;
  }

  downloadAll.disabled = true;

  const result = (await chrome.runtime
    .sendMessage({
      type: "open-track-download",
      scanId,
      selectedTopicIndices,
      trackDownloadMode: mode,
      outputFormat: format.value,
      trackQualityPreference: trackQuality.value,
      subtitleDownloadPreference: subtitleDownload.value,
      segmentConcurrency: Number(segmentConcurrency.value),
    })
    .catch(() => ({ ok: false }))) as
    { ok?: boolean; error?: string } | undefined;

  if (!result?.ok) {
    progressCard.dataset.state = "error";

    summary.textContent =
      result?.error ||
      "Could not open the track download. Refresh the source page and try again.";

    downloadAll.disabled = false;
  }
});

globalThis.addEventListener("error", setTrackFailure);
globalThis.addEventListener("unhandledrejection", setTrackFailure);

try {
  await refresh();
} catch {
  setTrackFailure();
}
