import type { RemuxErrorKind } from "../downloads/large-file-remux.ts";

/** Mutable state owned by a single track download queue. */
export interface TrackQueueState {
  consecutiveAuthFailures: number;
  haltedKind: RemuxErrorKind | null;
}

/** Records a failed topic and returns whether the track queue must pause. */
export function shouldHaltTrackQueue(
  errorKind: RemuxErrorKind,
  queueState: TrackQueueState,
): boolean {
  queueState.consecutiveAuthFailures =
    errorKind === "unauthorized" ? queueState.consecutiveAuthFailures + 1 : 0;

  if (
    errorKind === "rate-limited" ||
    errorKind === "engine" ||
    queueState.consecutiveAuthFailures >= 2
  ) {
    queueState.haltedKind = errorKind;

    return true;
  }

  return false;
}
