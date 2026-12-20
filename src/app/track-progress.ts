import {
  createTrackEtaState,
  estimateTrackRemainingMs,
  formatTrackCountdown,
  recordTrackEtaSample,
} from "../lib/downloads/track-eta.ts";
import {
  overallTrackProgress,
  updateTrackResourceProgress,
  type TrackResourceKind,
  type TrackResourceProgress,
  type TrackResourceStatus,
} from "../lib/downloads/track-resources.ts";
import type { DownloadPageState } from "./download-page-model.ts";

export interface TrackResourceElements {
  readonly panel: HTMLElement;
  readonly list: HTMLOListElement;
  readonly count: HTMLElement;
  readonly overallLabel: HTMLElement;
  readonly overallProgress: HTMLProgressElement;
}

interface TrackResourceViewDependencies {
  readonly elements: TrackResourceElements;
  readonly getResources: () => readonly TrackResourceProgress[];
  readonly setResources: (resources: TrackResourceProgress[]) => void;
  readonly getCurrentResourceId: () => string | null;
  readonly isTrackRunActive?: () => boolean;
  readonly now?: () => number;
}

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

interface TrackResourceRow {
  readonly progress: HTMLProgressElement;
  readonly state: HTMLElement;
}

function createTrackResourceRow(
  resource: TrackResourceProgress,
): TrackResourceRow & {
  readonly row: HTMLLIElement;
} {
  const row = document.createElement("li");
  const heading = document.createElement("div");
  const title = document.createElement("strong");
  const kind = document.createElement("span");
  const progress = document.createElement("progress");
  const state = document.createElement("span");

  row.className = "track-resource-row";
  row.dataset.resourceId = resource.id;
  heading.className = "track-resource-heading";
  title.className = "track-resource-title";
  title.textContent = resource.title;
  kind.className = "track-resource-state";
  kind.textContent = ` · ${RESOURCE_KIND_LABELS[resource.kind]}`;
  progress.className = "track-resource-progress";
  progress.max = 100;
  progress.value = resource.percentage;
  progress.setAttribute("aria-label", `${resource.title} download progress`);
  state.className = "track-resource-state";
  state.textContent = `${resource.status} · ${resource.percentage}%`;
  heading.append(title, kind);
  row.append(heading, progress, state);

  return { row, progress, state };
}

export function createTrackResourceView({
  elements,
  getResources,
  setResources,
  getCurrentResourceId,
  isTrackRunActive = () => true,
  now = Date.now,
}: TrackResourceViewDependencies): {
  readonly render: (resources: readonly TrackResourceProgress[]) => void;
  readonly setProgress: (
    resourceId: string | null,
    status: TrackResourceStatus,
    percentage: number,
  ) => void;
  readonly resourceId: (
    topicOrder: number,
    kind: TrackResourceKind,
    ordinal: number,
  ) => string | null;
  readonly updateCurrentProgress: (
    completedUnits: number,
    totalUnits: number,
  ) => void;
  readonly refreshOverallProgress: () => void;
} {
  const resourceRows = new Map<string, TrackResourceRow>();

  const etaHolder = {
    state: createTrackEtaState(),
    timer: null as ReturnType<typeof setInterval> | null,
  };

  const stopCountdownTimer = (): void => {
    if (etaHolder.timer !== null) {
      clearInterval(etaHolder.timer);
      etaHolder.timer = null;
    }
  };

  const updateOverallProgress = (): void => {
    const resources = getResources();
    const percentage = overallTrackProgress(resources);

    const remainingMs = isTrackRunActive()
      ? estimateTrackRemainingMs(etaHolder.state, resources, now())
      : null;

    const countdown = formatTrackCountdown(remainingMs);

    const completedCount = resources.filter(
      (resource) =>
        resource.status === "completed" || resource.status === "skipped",
    ).length;

    elements.overallProgress.max = 100;
    elements.overallProgress.value = percentage;

    elements.overallLabel.textContent = countdown
      ? `Track progress · ${percentage}% · ${countdown}`
      : `Track progress · ${percentage}%`;

    elements.count.textContent = `${completedCount} of ${resources.length} resources complete`;

    if (!countdown) {
      stopCountdownTimer();

      return;
    }

    etaHolder.timer ??= setInterval(() => {
      updateOverallProgress();
    }, 1000);
  };

  const render = (resources: readonly TrackResourceProgress[]): void => {
    etaHolder.state = createTrackEtaState();
    stopCountdownTimer();
    setResources([...resources]);
    resourceRows.clear();
    elements.list.replaceChildren();

    for (const resource of resources) {
      const { row, progress, state } = createTrackResourceRow(resource);

      elements.list.append(row);
      resourceRows.set(resource.id, { progress, state });
    }

    elements.panel.hidden = resources.length === 0;
    elements.count.textContent = `${resources.length} ${resources.length === 1 ? "resource" : "resources"}`;
    updateOverallProgress();
  };

  const setProgress = (
    resourceId: string | null,
    status: TrackResourceStatus,
    percentage: number,
  ): void => {
    if (!resourceId) {
      return;
    }

    const resources = [...getResources()];

    const resourceIndex = resources.findIndex(
      (candidateResource) => candidateResource.id === resourceId,
    );

    const resource = resources[resourceIndex];

    if (!resource) {
      return;
    }

    const updatedResource = updateTrackResourceProgress(
      resource,
      status,
      percentage,
    );

    resources[resourceIndex] = updatedResource;
    setResources(resources);

    etaHolder.state = recordTrackEtaSample(
      etaHolder.state,
      resources,
      now(),
      updatedResource,
    );

    const row = resourceRows.get(resourceId);

    if (row) {
      row.progress.value = updatedResource.percentage;
      row.state.textContent = `${updatedResource.status} · ${updatedResource.percentage}%`;
    }

    updateOverallProgress();
  };

  const findResourceId = (
    topicOrder: number,
    kind: TrackResourceKind,
    ordinal: number,
  ): string | null => {
    const resource = getResources().find(
      (entry) =>
        entry.topicOrder === topicOrder &&
        entry.kind === kind &&
        entry.ordinal === ordinal,
    );

    return resource?.id || null;
  };

  const updateCurrentProgress = (
    completedUnits: number,
    totalUnits: number,
  ): void => {
    const currentResourceId = getCurrentResourceId();

    if (!currentResourceId || totalUnits <= 0) {
      return;
    }

    setProgress(
      currentResourceId,
      "downloading",
      (completedUnits / totalUnits) * 100,
    );
  };

  return {
    render,
    setProgress,
    resourceId: findResourceId,
    updateCurrentProgress,
    refreshOverallProgress: updateOverallProgress,
  };
}

export function createDownloadTrackResourceView(
  appState: DownloadPageState,
  elements: TrackResourceElements,
) {
  return createTrackResourceView({
    elements,
    getResources: () => appState.trackResources,
    setResources: (resources) => {
      appState.trackResources = resources;
    },
    getCurrentResourceId: () => appState.currentTrackResourceId,
    isTrackRunActive: () => appState.trackRunActive,
  });
}
