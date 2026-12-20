import type {
  TrackResourceKind,
  TrackResourceProgress,
} from "./track-resources.ts";

const MIN_ELAPSED_FOR_ETA_MS = 1000;
const MIN_RATE_SAMPLE_MS = 250;
const MAX_IDLE_GAP_MS = 30_000;
const RATE_EWMA_ALPHA = 0.35;
const EWMA_RATE_WEIGHT = 0.65;
const AVERAGE_RATE_WEIGHT = 0.35;
const KIND_DURATION_EWMA_ALPHA = 0.4;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const MILLISECONDS_PER_SECOND = 1000;
const COMPLETE_PERCENTAGE = 100;

interface TrackEtaState {
  readonly startedAtMs: number | null;
  readonly lastSampleAtMs: number | null;
  readonly lastActiveUnits: number;
  readonly totalActiveUnits: number;
  readonly totalActiveElapsedMs: number;
  readonly ewmaRatePerMs: number | null;
  readonly resourceStartedAt: Readonly<Record<string, number>>;
  readonly completedDurationsByKind: Readonly<
    Partial<Record<TrackResourceKind, number>>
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
  ewmaRatePerMs: null,
  resourceStartedAt: Object.freeze({}),
  completedDurationsByKind: Object.freeze({}),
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
      resource.status === "skipped" ? total : total + resource.percentage,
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
  nowMs: number,
  updatedResource?: TrackResourceProgress,
): {
  readonly resourceStartedAt: Readonly<Record<string, number>>;
  readonly completedDurationsByKind: Readonly<
    Partial<Record<TrackResourceKind, number>>
  >;
} {
  if (!updatedResource) {
    return {
      resourceStartedAt: state.resourceStartedAt,
      completedDurationsByKind: state.completedDurationsByKind,
    };
  }

  if (
    updatedResource.status === "downloading" &&
    state.resourceStartedAt[updatedResource.id] === undefined
  ) {
    return {
      resourceStartedAt: Object.freeze({
        ...state.resourceStartedAt,
        [updatedResource.id]: nowMs,
      }),
      completedDurationsByKind: state.completedDurationsByKind,
    };
  }

  const startedAt = state.resourceStartedAt[updatedResource.id];

  if (updatedResource.status !== "completed" || startedAt === undefined) {
    return {
      resourceStartedAt: state.resourceStartedAt,
      completedDurationsByKind: state.completedDurationsByKind,
    };
  }

  const elapsedMs = nowMs - startedAt;

  if (elapsedMs <= 0) {
    return {
      resourceStartedAt: state.resourceStartedAt,
      completedDurationsByKind: state.completedDurationsByKind,
    };
  }

  const previousKindDuration =
    state.completedDurationsByKind[updatedResource.kind];

  const smoothedDuration =
    previousKindDuration === undefined
      ? elapsedMs
      : KIND_DURATION_EWMA_ALPHA * elapsedMs +
        (1 - KIND_DURATION_EWMA_ALPHA) * previousKindDuration;

  return {
    resourceStartedAt: state.resourceStartedAt,
    completedDurationsByKind: Object.freeze({
      ...state.completedDurationsByKind,
      [updatedResource.kind]: smoothedDuration,
    }),
  };
}

function effectiveRatePerMs(state: TrackEtaState): number | null {
  if (
    state.totalActiveUnits <= 0 ||
    state.totalActiveElapsedMs < MIN_ELAPSED_FOR_ETA_MS
  ) {
    return null;
  }

  const averageRate = state.totalActiveUnits / state.totalActiveElapsedMs;

  if (state.ewmaRatePerMs === null) {
    return averageRate;
  }

  return (
    EWMA_RATE_WEIGHT * state.ewmaRatePerMs + AVERAGE_RATE_WEIGHT * averageRate
  );
}

function computeBaselineRemainingMs(
  state: TrackEtaState,
  resources: readonly TrackResourceProgress[],
): number | null {
  const remainingResources = resources.filter(isRemainingResource);

  if (!remainingResources.length) {
    return null;
  }

  const rate = effectiveRatePerMs(state);

  if (rate === null) {
    return null;
  }

  const totalRemainingMs = remainingResources.reduce((total, resource) => {
    const remainingUnits = Math.max(
      0,
      COMPLETE_PERCENTAGE - resource.percentage,
    );

    const kindDuration = state.completedDurationsByKind[resource.kind];

    if (kindDuration !== undefined) {
      return total + kindDuration * (remainingUnits / COMPLETE_PERCENTAGE);
    }

    return total + remainingUnits / rate;
  }, 0);

  return Math.max(MILLISECONDS_PER_SECOND, Math.round(totalRemainingMs));
}

function nextEwmaRate(
  previousRate: number | null,
  deltaUnits: number,
  effectiveDeltaMs: number,
): number | null {
  if (deltaUnits <= 0 || effectiveDeltaMs < MIN_RATE_SAMPLE_MS) {
    return previousRate;
  }

  const sampleRate = deltaUnits / effectiveDeltaMs;

  if (previousRate === null) {
    return sampleRate;
  }

  return RATE_EWMA_ALPHA * sampleRate + (1 - RATE_EWMA_ALPHA) * previousRate;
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

  const timing = nextResourceTiming(state, nowMs, updatedResource);
  const deltaUnits = Math.max(0, activeUnits - state.lastActiveUnits);

  const rawDeltaMs =
    state.lastSampleAtMs === null
      ? 0
      : Math.max(0, nowMs - state.lastSampleAtMs);

  const effectiveDeltaMs = rawDeltaMs > MAX_IDLE_GAP_MS ? 0 : rawDeltaMs;
  const totalActiveUnits = state.totalActiveUnits + deltaUnits;
  const totalActiveElapsedMs = state.totalActiveElapsedMs + effectiveDeltaMs;

  const ewmaRatePerMs = nextEwmaRate(
    state.ewmaRatePerMs,
    deltaUnits,
    effectiveDeltaMs,
  );

  const candidateState: TrackEtaState = {
    startedAtMs: state.startedAtMs ?? nowMs,
    lastSampleAtMs: nowMs,
    lastActiveUnits: activeUnits,
    totalActiveUnits,
    totalActiveElapsedMs,
    ewmaRatePerMs,
    resourceStartedAt: timing.resourceStartedAt,
    completedDurationsByKind: timing.completedDurationsByKind,
    lastEstimateMs: null,
    lastEstimatedAtMs: null,
  };

  const lastEstimateMs = computeBaselineRemainingMs(candidateState, resources);

  return Object.freeze({
    ...candidateState,
    lastEstimateMs,
    lastEstimatedAtMs: lastEstimateMs === null ? null : nowMs,
  });
}

/**
 * Returns the decayed remaining download time in milliseconds for live ticking.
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

  const elapsedSinceEstimate = Math.max(0, nowMs - state.lastEstimatedAtMs);

  return Math.max(
    MILLISECONDS_PER_SECOND,
    Math.round(state.lastEstimateMs - elapsedSinceEstimate),
  );
}

/**
 * Formats remaining milliseconds into a compact countdown label.
 */
export function formatTrackCountdown(remainingMs: number | null): string {
  if (
    remainingMs === null ||
    !Number.isFinite(remainingMs) ||
    remainingMs <= 0
  ) {
    return "";
  }

  const totalSeconds = Math.max(
    1,
    Math.ceil(remainingMs / MILLISECONDS_PER_SECOND),
  );

  if (totalSeconds < SECONDS_PER_MINUTE) {
    return `~${totalSeconds}s left`;
  }

  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);

  const minutes = Math.floor(
    (totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE,
  );

  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  const paddedSeconds = String(seconds).padStart(2, "0");

  if (hours > 0) {
    const paddedMinutes = String(minutes).padStart(2, "0");

    return `~${hours}h ${paddedMinutes}m ${paddedSeconds}s left`;
  }

  return `~${minutes}m ${paddedSeconds}s left`;
}
