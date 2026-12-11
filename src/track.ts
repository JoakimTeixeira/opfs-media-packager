import {
  hasTopicVideo,
  isTopicSelectable,
  selectableTopicsForScan,
  pluralize,
  downloadButtonLabel,
  selectionUnitLabel,
  emptySelectionLabel,
  TOPIC_RESOURCE_COLUMNS,
  topicResourceCounts,
  scanStatusCopy,
  selectedIndicesForScan,
  setTopicSelected,
  trackRenderSignature,
  uniqueTopicSubtitleLanguages,
  type DiscoveredTopic,
  type TrackScan,
  type TopicResourceKind,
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
} from "../lib/downloads/download-preferences.ts";
import {
  DEFAULT_SEGMENT_CONCURRENCY,
  clampConcurrency,
} from "../lib/downloads/segments.ts";

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (!element) throw new Error(`Missing required element: ${selector}`);

  return element;
}

const scanId = new URLSearchParams(location.search).get("scan");
const title = requireElement<HTMLElement>("#title");
const summary = requireElement<HTMLElement>("#summary");
const progressLabel = requireElement<HTMLElement>("#progress-label");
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

const resourceIconPaths: Readonly<
  Record<TopicResourceKind, readonly string[]>
> = Object.freeze({
  video: [
    "M4 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z",
    "m9 9 5 3-5 3z",
    "m17 10 5-3v10l-5-3",
  ],
  quality: [
    "M12 3 14.8 8.7 21 9.6l-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z",
  ],
  subtitle: ["M4 4h16v13H11l-5 3v-3H4z", "M7 9h10", "M7 12.5h7"],
  markdown: [
    "M5 3h10l4 4v14H5z",
    "M15 3v5h4",
    "M8 12h8",
    "M8 17h8",
    "M10 10v5",
    "M14 10v5",
  ],
  pdf: ["M5 3h10l4 4v14H5z", "M15 3v5h4", "M8 15h8", "M8 18h5"],
  image: ["M4 4h16v16H4z", "m5 17 5-5 3 3 3-4 4 5", "M15.5 8.5h.01"],
  file: ["M5 3h10l4 4v14H5z", "M15 3v5h4", "M8 13h8", "M8 17h8"],
  diagram: [
    "M5 6h4v4H5z",
    "M15 14h4v4h-4z",
    "M15 4h4v4h-4z",
    "M9 8h4v8h2",
    "M13 6h2",
  ],
  slides: ["M3 4h18v12H3z", "M12 16v5", "M8 21h8", "m8 9 3 2 5-3"],
});

function resourceIcon(kind: TopicResourceKind): SVGSVGElement {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");

  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");

  for (const pathData of resourceIconPaths[kind]) {
    const path = document.createElementNS(namespace, "path");

    path.setAttribute("d", pathData);
    icon.append(path);
  }

  return icon;
}

function buildResourceLegend(): HTMLLIElement {
  const legendRow = document.createElement("li");
  const legend = document.createElement("div");

  legendRow.className = "topic-resource-guide";
  legendRow.setAttribute("aria-hidden", "true");
  legend.className = "topic-resource-legend";

  const spacer = document.createElement("span");

  spacer.className = "topic-resource-guide-spacer";

  for (const resource of TOPIC_RESOURCE_COLUMNS) {
    const heading = document.createElement("span");

    heading.className = `resource-column resource-${resource.kind}`;
    heading.title = resource.label;
    heading.textContent = resource.shortLabel;
    legend.append(heading);
  }

  legendRow.append(spacer, legend);

  return legendRow;
}

function buildEmptyTopicState(status: TrackScan["status"]): HTMLLIElement {
  const emptyState = document.createElement("li");

  emptyState.className = "topic-empty-state";
  emptyState.setAttribute("role", "status");

  emptyState.textContent =
    status === "scanning"
      ? "Topics with downloadable content will appear here as the scan finds them."
      : "No downloadable content was found for this Track.";

  return emptyState;
}

function updateSelectionControls(scan: TrackScan): void {
  const mode = activeDownloadMode();
  const selectable = selectableTopicsForScan(scan, mode);
  const total = selectable.length;

  const selectedCount = selectedIndicesForScan(
    scan,
    mode,
    deselectedTopicIndices,
  ).length;

  const allHaveVideo = total > 0 && selectable.every(hasTopicVideo);

  if (selectionCount) {
    const unit = selectionUnitLabel(mode, allHaveVideo);
    const emptyLabel = emptySelectionLabel(mode);

    selectionCount.textContent = total
      ? `${selectedCount} of ${total} ${pluralize(total, unit)} selected`
      : emptyLabel;
  }

  if (selectAllButton) {
    selectAllButton.disabled = total === 0 || selectedCount === total;
  }

  if (deselectAllButton) {
    deselectAllButton.disabled = total === 0 || selectedCount === 0;
  }

  downloadAll.disabled = scan.status !== "ready" || selectedCount === 0;
  downloadAll.textContent = downloadButtonLabel(selectedCount, total, mode);
}

function buildTopicRow(
  topic: DiscoveredTopic,
  mode: TrackDownloadMode,
): HTMLLIElement {
  const listItem = document.createElement("li");
  const applicable = isTopicSelectable(topic, mode);

  const isSelected =
    applicable && !deselectedTopicIndices.has(topic.topicIndex);

  listItem.classList.toggle("unavailable", !applicable);
  listItem.classList.toggle("deselected", applicable && !isSelected);
  const label = document.createElement("label");

  label.className = "topic-row";
  const checkbox = document.createElement("input");

  checkbox.type = "checkbox";
  checkbox.className = "topic-select";
  checkbox.disabled = !applicable;
  checkbox.checked = isSelected;
  checkbox.dataset.topicIndex = String(topic.topicIndex);
  checkbox.setAttribute("aria-label", `Select ${topic.title}`);

  checkbox.addEventListener("change", () => {
    setTopicSelected(
      deselectedTopicIndices,
      topic.topicIndex,
      checkbox.checked,
    );

    listItem.classList.toggle("deselected", !checkbox.checked);
    if (pageState.latestScan) updateSelectionControls(pageState.latestScan);
  });

  const copy = document.createElement("div");
  const name = document.createElement("div");

  name.className = "topic-name";
  name.textContent = topic.title;
  const folder = document.createElement("div");

  folder.className = "topic-folder";
  folder.textContent = topic.folderPath.join(" / ");
  copy.append(name, folder);
  label.append(checkbox, copy);
  const resources = document.createElement("div");

  resources.className = "topic-resources";
  resources.setAttribute("aria-label", "Available resources");

  for (const resource of topicResourceCounts(topic)) {
    const resourceCount = document.createElement("span");

    const subtitleLanguages =
      resource.kind === "subtitle"
        ? uniqueTopicSubtitleLanguages(topic)
        : undefined;

    const languageDetail = subtitleLanguages?.length
      ? ` (${subtitleLanguages.join(", ")})`
      : "";

    const countLabel = `${resource.label}: ${resource.count}${languageDetail}`;

    resourceCount.className = `topic-resource resource-${resource.kind}`;
    resourceCount.classList.toggle("is-empty", resource.count === 0);
    resourceCount.setAttribute("role", "img");
    resourceCount.setAttribute("aria-label", countLabel);
    resourceCount.title = countLabel;
    resourceCount.append(resourceIcon(resource.kind));

    const count = document.createElement("span");

    count.className = "topic-resource-count";
    count.textContent = resource.count ? String(resource.count) : "–";
    resourceCount.append(count);
    resources.append(resourceCount);
  }

  listItem.append(label, resources);

  return listItem;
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
  applyDownloadModeUi();
  updateSelectionControls(scan);

  const sorted = [...scan.discovered].sort(
    (left, right) => left.topicIndex - right.topicIndex,
  );

  const signature = trackRenderSignature(mode, sorted);

  if (signature === pageState.lastRenderedSignature) return;
  pageState.lastRenderedSignature = signature;

  topicList.replaceChildren(
    ...(sorted.length
      ? [
          buildResourceLegend(),
          ...sorted.map((topic) => buildTopicRow(topic, mode)),
        ]
      : [buildEmptyTopicState(scan.status)]),
  );
}

function setTrackFailure(): void {
  summary.textContent =
    "Something interrupted the track scan view. Reload this tab or start a new scan from the source page.";
}

async function refresh(): Promise<void> {
  if (!scanId) {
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
    summary.textContent =
      "The track scan expired. Start it again from the source page.";

    return;
  }

  render(scan);

  if (scan.status !== "ready") {
    setTimeout(() => {
      refresh().catch(setTrackFailure);
    }, 250);
  }
}

function savePreferences(): void {
  chrome.storage.local.set({
    trackDownloadMode: trackDownloadMode.value,
    preferredOutput: format.value,
    trackQualityPreference: trackQuality.value,
    subtitleDownloadPreference: subtitleDownload.value,
    segmentConcurrency: Number(segmentConcurrency.value),
  });
}

[
  trackDownloadMode,
  format,
  trackQuality,
  subtitleDownload,
  segmentConcurrency,
].forEach((control) => control.addEventListener("change", savePreferences));

trackDownloadMode.addEventListener("change", () => {
  applyDownloadModeUi();
  if (pageState.latestScan) render(pageState.latestScan);
});

chrome.storage.local
  .get({
    trackDownloadMode: DEFAULT_TRACK_DOWNLOAD_MODE,
    preferredOutput: DEFAULT_DOWNLOAD_PREFERENCES.outputFormat,
    trackQualityPreference: DEFAULT_DOWNLOAD_PREFERENCES.trackQualityPreference,
    batchQualityMode: DEFAULT_DOWNLOAD_PREFERENCES.trackQualityPreference,
    subtitleDownloadPreference:
      DEFAULT_DOWNLOAD_PREFERENCES.subtitleDownloadPreference,
    segmentConcurrency: DEFAULT_DOWNLOAD_PREFERENCES.segmentConcurrency,
  })
  .then(
    ({
      trackDownloadMode: savedTrackDownloadMode,
      preferredOutput,
      trackQualityPreference,
      batchQualityMode: legacyBatchQualityMode,
      subtitleDownloadPreference,
      segmentConcurrency: savedConcurrency,
    }) => {
      // batchQualityMode is the saved key used by older releases.
      trackDownloadMode.value = trackDownloadModeOrDefault(
        savedTrackDownloadMode,
      );

      format.value = outputFormatOrDefault(preferredOutput);

      trackQuality.value = trackQualityPreferenceOrDefault(
        String(trackQualityPreference || legacyBatchQualityMode || ""),
      );

      subtitleDownload.value = subtitleDownloadPreferenceOrDefault(
        String(subtitleDownloadPreference || ""),
      );

      segmentConcurrency.value = String(
        clampConcurrency(
          Number(savedConcurrency) || DEFAULT_SEGMENT_CONCURRENCY,
        ),
      );

      applyDownloadModeUi();
      if (pageState.latestScan) render(pageState.latestScan);
    },
  );

selectAllButton?.addEventListener("click", () => {
  if (!pageState.latestScan) return;
  deselectedTopicIndices.clear();

  for (const checkbox of topicList.querySelectorAll<HTMLInputElement>(
    ".topic-select:not(:disabled)",
  )) {
    checkbox.checked = true;
    checkbox.closest("li")?.classList.remove("deselected");
  }

  updateSelectionControls(pageState.latestScan);
});

deselectAllButton?.addEventListener("click", () => {
  if (!pageState.latestScan) return;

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

  updateSelectionControls(pageState.latestScan);
});

downloadAll.addEventListener("click", async () => {
  if (!pageState.latestScan) return;
  const mode = activeDownloadMode();

  const selectedTopicIndices = selectedIndicesForScan(
    pageState.latestScan,
    mode,
    deselectedTopicIndices,
  );

  if (!selectedTopicIndices.length) return;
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
    summary.textContent =
      result?.error ||
      "Could not open the track download. Refresh the source page and try again.";

    downloadAll.disabled = false;
  }
});

window.addEventListener("error", setTrackFailure);
window.addEventListener("unhandledrejection", setTrackFailure);

refresh().catch(setTrackFailure);
