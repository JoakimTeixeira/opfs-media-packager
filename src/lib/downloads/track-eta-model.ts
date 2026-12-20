import type {
  TrackResourceKind,
  TrackResourceProgress,
} from "./track-resources.ts";

export const MIN_ELAPSED_FOR_ETA_MS = 1000;
export const MAX_IDLE_GAP_MS = 30_000;
export const MILLISECONDS_PER_SECOND = 1000;
const MIN_RESOURCE_DURATION_MS = 100;
const MAX_RESOURCE_DURATION_MS = 3_600_000;
const KIND_DURATION_EWMA_ALPHA = 0.2;
const MEAN_DURATION_WEIGHT = 0.65;
const EWMA_DURATION_WEIGHT = 0.35;
const PRIOR_WEIGHT = 1;
const MIN_SAMPLES_FOR_WINSORIZE = 2;
const OUTLIER_LOW_FACTOR = 0.25;
const OUTLIER_HIGH_FACTOR = 3;
const MIN_INFLIGHT_PERCENT = 10;
const EARLY_INFLIGHT_BLEND_PERCENT = 25;
const MAX_INFLIGHT_WEIGHT = 0.8;
const INFLIGHT_HIGH_FACTOR = 6;
const TAU_DOWN_MS = 4_000;
const TAU_UP_MS = 20_000;
const COMPLETE_PERCENTAGE = 100;

const DEFAULT_KIND_DURATION_MS: Readonly<Record<TrackResourceKind, number>> =
  Object.freeze({
    video: 45_000,
    slides: 4_000,
    diagram: 3_000,
    pdf: 2_000,
    document: 2_000,
    image: 800,
    subtitle: 600,
    markdown: 400,
  });

export interface KindDurationStats {
  readonly count: number;
  readonly totalMs: number;
  readonly ewmaMs: number;
}

interface TrackEtaModelSnapshot {
  readonly activeClockMs: number;
  readonly resourceStartedAt: Readonly<Record<string, number>>;
  readonly kindStats: Readonly<
    Partial<Record<TrackResourceKind, KindDurationStats>>
  >;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function updateKindStats(
  previous: KindDurationStats | undefined,
  rawElapsedMs: number,
): KindDurationStats {
  const clampedMs = clamp(
    rawElapsedMs,
    MIN_RESOURCE_DURATION_MS,
    MAX_RESOURCE_DURATION_MS,
  );

  if (!previous) {
    return Object.freeze({ count: 1, totalMs: clampedMs, ewmaMs: clampedMs });
  }

  const previousMean = previous.totalMs / previous.count;

  const sampleMs =
    previous.count >= MIN_SAMPLES_FOR_WINSORIZE
      ? clamp(
          clampedMs,
          previousMean * OUTLIER_LOW_FACTOR,
          previousMean * OUTLIER_HIGH_FACTOR,
        )
      : clampedMs;

  return Object.freeze({
    count: previous.count + 1,
    totalMs: previous.totalMs + sampleMs,
    ewmaMs:
      KIND_DURATION_EWMA_ALPHA * sampleMs +
      (1 - KIND_DURATION_EWMA_ALPHA) * previous.ewmaMs,
  });
}

function inflightDurationEstimateMs(
  state: TrackEtaModelSnapshot,
  resources: readonly TrackResourceProgress[],
  kind: TrackResourceKind,
  priorMs: number,
): number | null {
  const active = resources.find((resource) => {
    if (
      resource.kind !== kind ||
      resource.status !== "downloading" ||
      resource.percentage < MIN_INFLIGHT_PERCENT
    ) {
      return false;
    }

    const startedAt = state.resourceStartedAt[resource.id];

    return (
      startedAt !== undefined &&
      state.activeClockMs - startedAt >= MIN_ELAPSED_FOR_ETA_MS
    );
  });

  if (!active) {
    return null;
  }

  const activeElapsed =
    state.activeClockMs - state.resourceStartedAt[active.id];

  const fraction = active.percentage / COMPLETE_PERCENTAGE;

  const impliedMs = clamp(
    activeElapsed / fraction,
    priorMs * OUTLIER_LOW_FACTOR,
    priorMs * INFLIGHT_HIGH_FACTOR,
  );

  const weight = Math.min(MAX_INFLIGHT_WEIGHT, fraction);

  return weight * impliedMs + (1 - weight) * priorMs;
}

export function estimateKindDurationMs(
  state: TrackEtaModelSnapshot,
  resources: readonly TrackResourceProgress[],
  kind: TrackResourceKind,
): number {
  const priorMs = DEFAULT_KIND_DURATION_MS[kind];
  const stats = state.kindStats[kind];

  if (stats && stats.count > 0) {
    const meanMs = stats.totalMs / stats.count;

    const observedMs =
      MEAN_DURATION_WEIGHT * meanMs + EWMA_DURATION_WEIGHT * stats.ewmaMs;

    return (
      (PRIOR_WEIGHT * priorMs + stats.count * observedMs) /
      (PRIOR_WEIGHT + stats.count)
    );
  }

  return inflightDurationEstimateMs(state, resources, kind, priorMs) ?? priorMs;
}

export function estimateActiveResourceRemainingMs(
  state: TrackEtaModelSnapshot,
  resource: TrackResourceProgress,
  kindDurationMs: number,
): number {
  const startedAt = state.resourceStartedAt[resource.id];

  const activeElapsed =
    startedAt === undefined ? 0 : Math.max(0, state.activeClockMs - startedAt);

  if (resource.percentage > 0 && activeElapsed >= MIN_ELAPSED_FOR_ETA_MS) {
    const impliedRemaining =
      activeElapsed *
      ((COMPLETE_PERCENTAGE - resource.percentage) / resource.percentage);

    const stats = state.kindStats[resource.kind];

    if (stats && resource.percentage < EARLY_INFLIGHT_BLEND_PERCENT) {
      const priorRemaining =
        kindDurationMs *
        ((COMPLETE_PERCENTAGE - resource.percentage) / COMPLETE_PERCENTAGE);

      const weight = resource.percentage / EARLY_INFLIGHT_BLEND_PERCENT;

      return weight * impliedRemaining + (1 - weight) * priorRemaining;
    }

    return impliedRemaining;
  }

  return Math.max(MILLISECONDS_PER_SECOND, kindDurationMs - activeElapsed);
}

export function smoothRemainingEstimateMs(
  lastEstimateMs: number | null,
  lastEstimatedAtMs: number | null,
  rawRemainingMs: number | null,
  nowMs: number,
): number | null {
  if (rawRemainingMs === null) {
    return null;
  }

  if (lastEstimateMs === null || lastEstimatedAtMs === null) {
    return rawRemainingMs;
  }

  const dtMs = Math.min(
    MAX_IDLE_GAP_MS,
    Math.max(0, nowMs - lastEstimatedAtMs),
  );

  const decayedPrevious = Math.max(
    MILLISECONDS_PER_SECOND,
    lastEstimateMs - dtMs,
  );

  const tau = rawRemainingMs <= decayedPrevious ? TAU_DOWN_MS : TAU_UP_MS;
  const alpha = dtMs > 0 ? 1 - Math.exp(-dtMs / tau) : 0;

  const smoothed = decayedPrevious + alpha * (rawRemainingMs - decayedPrevious);

  return Math.max(MILLISECONDS_PER_SECOND, Math.round(smoothed));
}
