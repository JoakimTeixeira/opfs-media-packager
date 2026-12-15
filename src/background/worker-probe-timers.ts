import type { TimerHandle } from "./types.ts";

export function createWorkerProbeTimers(
  timers: Map<number, TimerHandle>,
  advanceWorkerProbe: (tabId: number) => Promise<void>,
) {
  function scheduleWorkerEarlyAdvance(tabId: number, delayMs: number): void {
    const existing = timers.get(tabId);

    if (existing !== undefined) {
      clearTimeout(existing);
    }

    const timer = setTimeout(() => {
      timers.delete(tabId);
      advanceWorkerProbe(tabId).catch(() => {});
    }, delayMs);

    timers.set(tabId, timer);
  }

  function clearWorkerEarlyAdvance(tabId: number): void {
    const existing = timers.get(tabId);

    if (existing !== undefined) {
      clearTimeout(existing);
      timers.delete(tabId);
    }
  }

  return Object.freeze({ scheduleWorkerEarlyAdvance, clearWorkerEarlyAdvance });
}
