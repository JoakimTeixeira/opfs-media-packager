import type {
  TrackResourceKind,
  TrackResourceProgress,
} from "./track-resources.ts";
import {
  estimateActiveResourceRemainingMs,
  estimateKindDurationMs,
  MAX_IDLE_GAP_MS,
  MILLISECONDS_PER_SECOND,
  MIN_ELAPSED_FOR_ETA_MS,
  smoothRemainingEstimateMs,
  updateKindStats,
  type KindDurationStats,
} from "./track-eta-model.ts";

export { formatTrackCountdown } from "./track-eta-format.ts";

const MAX_LIVE_TICK_DECAY_MS = 15_000;

interface TrackEtaState {
  readonly startedAtMs: number | null;
  readonly lastSampleAtMs: number | null;
  readonly lastActiveUnits: number;
  readonly totalActiveUnits: number;
  readonly totalActiveElapsedMs: number;
  readonly activeClockMs: number;
  readonly resourceStartedAt: Readonly<Record<string, number>>;
  readonly kindStats: Readonly<
    Partial<Record<TrackResourceKind, KindDurationStats>>
  >;
  readonly lastEstimateMs: number | null;
  readonly lastEstimatedAtMs: number | null;
}

const INITIAL_TRACK_ETA_STATE: TrackEtaState = Object.freeze({
  startedAtMs: null,
  lastSampleAtMs: null,
  lastActiveUnits: 0,
  totalActiveUnits: 0,
  totalActiveElapsedMs: 0,
  activeClockMs: 0,
  resourceStartedAt: Object.freeze({}),
  kindStats: Object.freeze({}),
  lastEstimateMs: null,
  lastEstimatedAtMs: null,
});

export function createTrackEtaState(): TrackEtaState {
  return INITIAL_TRACK_ETA_STATE;
}

function isRemainingResource(resource: TrackResourceProgress): boolean {
  return resource.status === "pending" || resource.status === "downloading";
}

function sumActiveUnits(resources: readonly TrackResourceProgress[]): number {
  return resources.reduce(
    (total, resource) =>
      resource.status === "skipped" || resource.status === "reused"
        ? total
        : total + resource.percentage,
    0,
  );
}

function hasDownloadingResource(
  resources: readonly TrackResourceProgress[],
): boolean {
  return resources.some((resource) => resource.status === "downloading");
}

function nextResourceTiming(
  state: TrackEtaState,
  activeClockMs: number,
  updatedResource?: TrackResourceProgress,
): Pick<TrackEtaState, "resourceStartedAt" | "kindStats"> {
  if (!updatedResource) {
    return {
      resourceStartedAt: state.resourceStartedAt,
      kindStats: state.kindStats,
    };
  }

  if (
    updatedResource.status === "downloading" &&
    state.resourceStartedAt[updatedResource.id] === undefined
  ) {
    return {
      resourceStartedAt: Object.freeze({
        ...state.resourceStartedAt,
        [updatedResource.id]: activeClockMs,
      }),
      kindStats: state.kindStats,
    };
  }

  const startedAt = state.resourceStartedAt[updatedResource.id];

  if (updatedResource.status !== "completed" || startedAt === undefined) {
    return {
      resourceStartedAt: state.resourceStartedAt,
      kindStats: state.kindStats,
    };
  }

  const elapsedMs = activeClockMs - startedAt;

  if (elapsedMs <= 0) {
    return {
      resourceStartedAt: state.resourceStartedAt,
      kindStats: state.kindStats,
    };
  }

  return {
    resourceStartedAt: state.resourceStartedAt,
    kindStats: Object.freeze({
      ...state.kindStats,
      [updatedResource.kind]: updateKindStats(
        state.kindStats[updatedResource.kind],
        elapsedMs,
      ),
    }),
  };
}

function computeBaselineRemainingMs(
  state: TrackEtaState,
  resources: readonly TrackResourceProgress[],
): number | null {
  if (
    state.totalActiveUnits <= 0 ||
    state.totalActiveElapsedMs < MIN_ELAPSED_FOR_ETA_MS
  ) {
    return null;
  }

  const remainingResources = resources.filter(isRemainingResource);

  if (!remainingResources.length) {
    return null;
  }

  const kindDurationCache = new Map<TrackResourceKind, number>();

  const getKindDuration = (kind: TrackResourceKind): number => {
    const cached = kindDurationCache.get(kind);

    if (cached !== undefined) {
      return cached;
    }

    const estimated = estimateKindDurationMs(state, resources, kind);

    kindDurationCache.set(kind, estimated);

    return estimated;
  };

  const totalRemainingMs = remainingResources.reduce((total, resource) => {
    const kindDurationMs = getKindDuration(resource.kind);

    return resource.status === "downloading"
      ? total +
          estimateActiveResourceRemainingMs(state, resource, kindDurationMs)
      : total + kindDurationMs;
  }, 0);

  return Math.max(MILLISECONDS_PER_SECOND, Math.round(totalRemainingMs));
}

/**
 * Records a resource progress observation and updates the smoothed ETA state.
 */
export function recordTrackEtaSample(
  state: TrackEtaState,
  resources: readonly TrackResourceProgress[],
  nowMs: number,
  updatedResource?: TrackResourceProgress,
): TrackEtaState {
  const activeUnits = sumActiveUnits(resources);

  if (activeUnits === 0 && !hasDownloadingResource(resources)) {
    return INITIAL_TRACK_ETA_STATE;
  }

  const deltaUnits = Math.max(0, activeUnits - state.lastActiveUnits);

  const rawDeltaMs =
    state.lastSampleAtMs === null
      ? 0
      : Math.max(0, nowMs - state.lastSampleAtMs);

  const effectiveDeltaMs = rawDeltaMs > MAX_IDLE_GAP_MS ? 0 : rawDeltaMs;
  const activeClockMs = state.activeClockMs + effectiveDeltaMs;
  const timing = nextResourceTiming(state, activeClockMs, updatedResource);

  const candidateState: TrackEtaState = {
    startedAtMs: state.startedAtMs ?? nowMs,
    lastSampleAtMs: nowMs,
    lastActiveUnits: activeUnits,
    totalActiveUnits: state.totalActiveUnits + deltaUnits,
    totalActiveElapsedMs: activeClockMs,
    activeClockMs,
    resourceStartedAt: timing.resourceStartedAt,
    kindStats: timing.kindStats,
    lastEstimateMs: null,
    lastEstimatedAtMs: null,
  };

  const rawEstimateMs = computeBaselineRemainingMs(candidateState, resources);

  const lastEstimateMs = smoothRemainingEstimateMs(
    state.lastEstimateMs,
    state.lastEstimatedAtMs,
    rawEstimateMs,
    nowMs,
  );

  return Object.freeze({
    ...candidateState,
    lastEstimateMs,
    lastEstimatedAtMs: lastEstimateMs === null ? null : nowMs,
  });
}

/**
 * Returns the stall-capped remaining download time in milliseconds for live ticking.
 */
export function estimateTrackRemainingMs(
  state: TrackEtaState,
  resources: readonly TrackResourceProgress[],
  nowMs: number,
): number | null {
  if (!resources.some(isRemainingResource)) {
    return null;
  }

  if (state.lastEstimateMs === null || state.lastEstimatedAtMs === null) {
    return null;
  }

  const elapsedSinceEstimate = Math.min(
    MAX_LIVE_TICK_DECAY_MS,
    Math.max(0, nowMs - state.lastEstimatedAtMs),
  );

  return Math.max(
    MILLISECONDS_PER_SECOND,
    Math.round(state.lastEstimateMs - elapsedSinceEstimate),
  );
}
