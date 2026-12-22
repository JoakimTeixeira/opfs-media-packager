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
import {
  createActiveRowScroller,
  createTrackResourceRow,
  overallTrackState,
  updateTrackResourceRow,
  type TrackResourceRow,
} from "./track-progress-row.ts";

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
    detail?: string,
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

  const rowScroller = createActiveRowScroller(elements.list, resourceRows);

  const stopCountdownTimer = (): void => {
    if (etaHolder.timer !== null) {
      clearInterval(etaHolder.timer);
      etaHolder.timer = null;
    }
  };

  const updateOverallProgress = (): void => {
    const resources = getResources();
    const percentage = overallTrackProgress(resources);
    const runActive = isTrackRunActive();

    const remainingMs = runActive
      ? estimateTrackRemainingMs(etaHolder.state, resources, now())
      : null;

    const countdown = formatTrackCountdown(remainingMs);

    const completedCount = resources.filter(
      (resource) => resource.status === "completed",
    ).length;

    const skippedCount = resources.filter(
      (resource) => resource.status === "skipped",
    ).length;

    const reusedCount = resources.filter(
      (resource) => resource.status === "reused",
    ).length;

    const failedCount = resources.filter(
      (resource) => resource.status === "failed",
    ).length;

    elements.overallProgress.max = 100;
    elements.overallProgress.value = percentage;

    elements.overallLabel.textContent = countdown
      ? `Track progress · ${percentage}% · ${countdown}`
      : `Track progress · ${percentage}%`;

    const summarySuffix = [
      skippedCount > 0 ? `${skippedCount} skipped` : "",
      reusedCount > 0 ? `${reusedCount} reused` : "",
      failedCount > 0 ? `${failedCount} failed` : "",
    ]
      .filter(Boolean)
      .join(" · ");

    const baseCount =
      skippedCount > 0 || reusedCount > 0
        ? `${completedCount} of ${resources.length} downloaded`
        : `${completedCount} of ${resources.length} resources complete`;

    elements.count.textContent = summarySuffix
      ? `${baseCount} · ${summarySuffix}`
      : baseCount;

    elements.panel.dataset.trackState = overallTrackState({
      resourceCount: resources.length,
      percentage,
      failedCount,
      runActive,
    });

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
    rowScroller.reset();
    stopCountdownTimer();
    setResources([...resources]);
    resourceRows.clear();
    elements.list.replaceChildren();

    for (const resource of resources) {
      const entry = createTrackResourceRow(resource);

      elements.list.append(entry.row);
      resourceRows.set(resource.id, entry);
    }

    elements.panel.hidden = resources.length === 0;
    updateOverallProgress();
  };

  const setProgress = (
    resourceId: string | null,
    status: TrackResourceStatus,
    percentage: number,
    detail?: string,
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
      detail,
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
      updateTrackResourceRow(row, updatedResource);
    }

    if (updatedResource.status === "downloading") {
      rowScroller.reveal(resourceId);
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
