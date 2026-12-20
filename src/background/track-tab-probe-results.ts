import type { TrackProbeResult } from "./types.ts";

export function acquireRuleSlot(
  inUseRuleSlots: Set<number>,
  inspectConcurrency: number,
  workerRuntime: { nextAuthorizationSlot: number },
): number {
  const freeSlot = Array.from(
    { length: inspectConcurrency },
    (_unused, index) => index,
  ).find((index) => !inUseRuleSlots.has(index));

  const slot =
    freeSlot ?? workerRuntime.nextAuthorizationSlot % inspectConcurrency;

  if (freeSlot === undefined) {
    workerRuntime.nextAuthorizationSlot += 1;
  }

  inUseRuleSlots.add(slot);

  return slot;
}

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
