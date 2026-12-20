const MILLISECONDS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const EXACT_SECONDS_LIMIT = 120;
const COARSE_SECONDS_STEP = 5;
const COARSE_MINUTES_LIMIT = 600;
const PADDED_UNIT_WIDTH = 2;

function formatMinutesAndSeconds(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;

  return `~${minutes}m ${String(seconds).padStart(PADDED_UNIT_WIDTH, "0")}s left`;
}

/**
 * Formats remaining milliseconds into a compact, coarsened countdown label.
 */
export function formatTrackCountdown(remainingMs: number | null): string {
  if (
    remainingMs === null ||
    !Number.isFinite(remainingMs) ||
    remainingMs <= 0
  ) {
    return "";
  }

  const rawSeconds = Math.max(
    1,
    Math.ceil(remainingMs / MILLISECONDS_PER_SECOND),
  );

  if (rawSeconds < SECONDS_PER_MINUTE) {
    return `~${rawSeconds}s left`;
  }

  if (rawSeconds < EXACT_SECONDS_LIMIT) {
    return formatMinutesAndSeconds(rawSeconds);
  }

  const steppedSeconds =
    rawSeconds < COARSE_MINUTES_LIMIT
      ? Math.ceil(rawSeconds / COARSE_SECONDS_STEP) * COARSE_SECONDS_STEP
      : rawSeconds;

  if (steppedSeconds < COARSE_MINUTES_LIMIT) {
    return formatMinutesAndSeconds(steppedSeconds);
  }

  const totalMinutes = Math.round(steppedSeconds / SECONDS_PER_MINUTE);

  if (totalMinutes < MINUTES_PER_HOUR) {
    return `~${totalMinutes}m left`;
  }

  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;

  return `~${hours}h ${String(minutes).padStart(PADDED_UNIT_WIDTH, "0")}m left`;
}
