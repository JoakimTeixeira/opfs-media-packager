import type { TrackProbeResult } from "./types.ts";

export function failedTrackProbeResult(
  unresolvedIndices: readonly number[],
): TrackProbeResult {
  return {
    ok: false,
    rateLimited: false,
    unresolvedIndices: [...unresolvedIndices],
    unresolvedLinks: {},
    unresolvedLinkLists: {},
  };
}
