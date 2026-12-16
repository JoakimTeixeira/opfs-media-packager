import {
  hasTopicVideo,
  isTopicSelectable,
  pluralize,
  downloadButtonLabel,
  selectionUnitLabel,
  emptySelectionLabel,
  TOPIC_RESOURCE_COLUMNS,
  topicResourceCounts,
  selectableTopicsForScan,
  selectedIndicesForScan,
  setTopicSelected,
  uniqueTopicSubtitleLanguages,
  type DiscoveredTopic,
  type TrackScan,
  type TopicResourceKind,
} from "../track-view.ts";
import type { TrackDownloadMode } from "../lib/downloads/download-preferences.ts";

const DOCUMENT_ICON_OUTLINE_PATH = "M5 3h10l4 4v14H5z";
const ARIA_LABEL_ATTRIBUTE = "aria-label";

export interface TrackTopicListContext {
  readonly activeDownloadMode: () => TrackDownloadMode;
  readonly deselectedTopicIndices: Set<number>;
  readonly selectionCount: HTMLElement | null;
  readonly selectAllButton: HTMLButtonElement | null;
  readonly deselectAllButton: HTMLButtonElement | null;
  readonly downloadAll: HTMLButtonElement;
  readonly latestScan: () => TrackScan | null;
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
    DOCUMENT_ICON_OUTLINE_PATH,
    "M15 3v5h4",
    "M8 12h8",
    "M8 17h8",
    "M10 10v5",
    "M14 10v5",
  ],
  pdf: [DOCUMENT_ICON_OUTLINE_PATH, "M15 3v5h4", "M8 15h8", "M8 18h5"],
  image: ["M4 4h16v16H4z", "m5 17 5-5 3 3 3-4 4 5", "M15.5 8.5h.01"],
  file: [DOCUMENT_ICON_OUTLINE_PATH, "M15 3v5h4", "M8 13h8", "M8 17h8"],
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

export function buildResourceLegend(): HTMLLIElement {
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

export function buildEmptyTopicState(
  status: TrackScan["status"],
): HTMLLIElement {
  const emptyState = document.createElement("li");

  emptyState.className = "topic-empty-state";
  emptyState.setAttribute("role", "status");

  emptyState.textContent =
    status === "scanning"
      ? "Topics with downloadable content will appear here as the scan finds them."
      : "No downloadable content was found for this Track.";

  return emptyState;
}

export function updateSelectionControls(
  scan: TrackScan,
  context: TrackTopicListContext,
): void {
  const mode = context.activeDownloadMode();
  const selectable = selectableTopicsForScan(scan, mode);
  const total = selectable.length;

  const selectedCount = selectedIndicesForScan(
    scan,
    mode,
    context.deselectedTopicIndices,
  ).length;

  const allHaveVideo = total > 0 && selectable.every(hasTopicVideo);

  if (context.selectionCount) {
    const unit = selectionUnitLabel(mode, allHaveVideo);
    const emptyLabel = emptySelectionLabel(mode);

    context.selectionCount.textContent = total
      ? `${selectedCount} of ${total} ${pluralize(total, unit)} selected`
      : emptyLabel;
  }

  if (context.selectAllButton) {
    context.selectAllButton.disabled = total === 0 || selectedCount === total;
  }

  if (context.deselectAllButton) {
    context.deselectAllButton.disabled = total === 0 || selectedCount === 0;
  }

  context.downloadAll.disabled = scan.status !== "ready" || selectedCount === 0;

  context.downloadAll.textContent = downloadButtonLabel(
    selectedCount,
    total,
    mode,
  );
}

export function buildTopicRow(
  topic: DiscoveredTopic,
  mode: TrackDownloadMode,
  context: TrackTopicListContext,
): HTMLLIElement {
  const listItem = document.createElement("li");
  const applicable = isTopicSelectable(topic, mode);

  const isSelected =
    applicable && !context.deselectedTopicIndices.has(topic.topicIndex);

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
  checkbox.setAttribute(ARIA_LABEL_ATTRIBUTE, `Select ${topic.title}`);

  checkbox.addEventListener("change", () => {
    setTopicSelected(
      context.deselectedTopicIndices,
      topic.topicIndex,
      checkbox.checked,
    );

    listItem.classList.toggle("deselected", !checkbox.checked);
    const latestScan = context.latestScan();

    if (latestScan) {
      updateSelectionControls(latestScan, context);
    }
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
  resources.setAttribute(ARIA_LABEL_ATTRIBUTE, "Available resources");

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
    resourceCount.setAttribute(ARIA_LABEL_ATTRIBUTE, countLabel);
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
