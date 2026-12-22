import type {
  TrackResourceKind,
  TrackResourceProgress,
  TrackResourceStatus,
} from "../lib/downloads/track-resources.ts";

const RESOURCE_KIND_LABELS: Readonly<Record<TrackResourceKind, string>> =
  Object.freeze({
    video: "Video",
    subtitle: "Subtitle",
    markdown: "Markdown",
    pdf: "PDF",
    image: "Image",
    document: "Document",
    diagram: "Diagram",
    slides: "Slides",
  });

const DOCUMENT_ICON_PATH = "M5 3h10l4 4v14H5z";

const RESOURCE_KIND_ICON_PATHS: Readonly<
  Record<TrackResourceKind, readonly string[]>
> = Object.freeze({
  video: [
    "M4 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z",
    "m9 9 5 3-5 3z",
    "m17 10 5-3v10l-5-3",
  ],
  subtitle: ["M4 4h16v13H11l-5 3v-3H4z", "M7 9h10", "M7 12.5h7"],
  markdown: [
    DOCUMENT_ICON_PATH,
    "M15 3v5h4",
    "M8 12h8",
    "M8 17h8",
    "M10 10v5",
    "M14 10v5",
  ],
  pdf: [DOCUMENT_ICON_PATH, "M15 3v5h4", "M8 15h8", "M8 18h5"],
  image: ["M4 4h16v16H4z", "m5 17 5-5 3 3 3-4 4 5", "M15.5 8.5h.01"],
  document: [DOCUMENT_ICON_PATH, "M15 3v5h4", "M8 13h8", "M8 17h8"],
  diagram: [
    "M5 6h4v4H5z",
    "M15 14h4v4h-4z",
    "M15 4h4v4h-4z",
    "M9 8h4v8h2",
    "M13 6h2",
  ],
  slides: ["M3 4h18v12H3z", "M12 16v5", "M8 21h8", "m8 9 3 2 5-3"],
});

function createKindIcon(kind: TrackResourceKind): SVGSVGElement {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");

  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  for (const pathData of RESOURCE_KIND_ICON_PATHS[kind]) {
    const path = document.createElementNS(namespace, "path");

    path.setAttribute("d", pathData);
    svg.append(path);
  }

  return svg;
}

const RESOURCE_STATUS_LABELS: Readonly<Record<TrackResourceStatus, string>> =
  Object.freeze({
    pending: "Pending",
    downloading: "Downloading",
    completed: "Completed",
    skipped: "Skipped",
    reused: "Reused",
    failed: "Failed",
  });

type OverallTrackState = "running" | "completed" | "error" | "paused";

export interface TrackResourceRow {
  readonly row: HTMLLIElement;
  readonly detail: HTMLElement;
  readonly progress: HTMLProgressElement;
  readonly state: HTMLElement;
}

function formatResourceStateText(
  status: TrackResourceStatus,
  percentage: number,
): string {
  const label = RESOURCE_STATUS_LABELS[status];

  return status === "downloading" ? `${label} · ${percentage}%` : label;
}

export function overallTrackState(options: {
  readonly resourceCount: number;
  readonly percentage: number;
  readonly failedCount: number;
  readonly runActive: boolean;
}): OverallTrackState {
  if (options.failedCount > 0) {
    return "error";
  }

  if (
    !options.runActive &&
    options.resourceCount > 0 &&
    options.percentage === 100
  ) {
    return "completed";
  }

  return options.runActive ? "running" : "paused";
}

export function updateTrackResourceRow(
  row: TrackResourceRow,
  resource: TrackResourceProgress,
): void {
  const detailText = resource.detail?.trim() || "";

  row.row.dataset.status = resource.status;
  row.progress.value = resource.percentage;
  row.detail.textContent = detailText;
  row.detail.hidden = !detailText;
  row.state.title = detailText;

  row.state.textContent = formatResourceStateText(
    resource.status,
    resource.percentage,
  );
}

export function createTrackResourceRow(
  resource: TrackResourceProgress,
): TrackResourceRow {
  const row = document.createElement("li");
  const main = document.createElement("div");
  const title = document.createElement("strong");
  const detail = document.createElement("span");
  const kind = document.createElement("span");
  const progress = document.createElement("progress");
  const state = document.createElement("span");

  row.className = "track-resource-row";
  row.dataset.resourceId = resource.id;
  main.className = "track-resource-main";
  title.className = "track-resource-title";
  title.textContent = resource.title;
  detail.className = "track-resource-detail";
  main.append(title, detail);
  kind.className = "track-resource-kind";

  kind.append(
    createKindIcon(resource.kind),
    document.createTextNode(RESOURCE_KIND_LABELS[resource.kind]),
  );

  progress.className = "track-resource-progress";
  progress.max = 100;
  progress.setAttribute("aria-label", `${resource.title} download progress`);
  state.className = "track-resource-state";

  const entry: TrackResourceRow = { row, detail, progress, state };

  updateTrackResourceRow(entry, resource);
  row.append(main, " ", kind, progress, state);

  return entry;
}

function isRowVisibleInList(
  list: HTMLOListElement,
  row: HTMLLIElement,
): boolean {
  const rowTop = row.offsetTop - list.offsetTop;
  const rowBottom = rowTop + row.offsetHeight;

  return (
    rowTop >= list.scrollTop && rowBottom <= list.scrollTop + list.clientHeight
  );
}

/**
 * Keeps the active downloading row visible inside the scrollable resource list
 * without hijacking the scroll position if the user scrolled away to inspect
 * earlier items.
 */
export function createActiveRowScroller(
  list: HTMLOListElement,
  resourceRows: ReadonlyMap<string, TrackResourceRow>,
): {
  readonly reset: () => void;
  readonly reveal: (resourceId: string) => void;
} {
  const scrollState = {
    lastResourceId: null as string | null,
    userPinnedAway: false,
    ignoringScroll: false,
  };

  list.addEventListener("scroll", () => {
    if (scrollState.ignoringScroll) {
      return;
    }

    const activeRow = scrollState.lastResourceId
      ? resourceRows.get(scrollState.lastResourceId)?.row
      : undefined;

    scrollState.userPinnedAway = activeRow
      ? !isRowVisibleInList(list, activeRow)
      : false;
  });

  return Object.freeze({
    reset: () => {
      scrollState.lastResourceId = null;
      scrollState.userPinnedAway = false;
    },
    reveal: (resourceId: string) => {
      if (resourceId === scrollState.lastResourceId) {
        return;
      }

      scrollState.lastResourceId = resourceId;
      const row = resourceRows.get(resourceId);

      if (scrollState.userPinnedAway || !row || list.clientHeight <= 0) {
        return;
      }

      const rowTop = row.row.offsetTop - list.offsetTop;
      const rowBottom = rowTop + row.row.offsetHeight;
      const viewTop = list.scrollTop;
      const viewBottom = viewTop + list.clientHeight;

      if (rowTop >= viewTop && rowBottom <= viewBottom) {
        return;
      }

      scrollState.ignoringScroll = true;

      list.scrollTop =
        rowTop < viewTop ? rowTop : rowBottom - list.clientHeight;

      scrollState.ignoringScroll = false;
    },
  });
}
