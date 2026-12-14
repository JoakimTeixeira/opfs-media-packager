import { createWorkerProbeTimers } from "./worker-probe-timers.ts";
import type { TimerHandle } from "./types.ts";

export function createWorkerRuntime() {
  const runtime = {
    nextAuthorizationSlot: 0,
    detectionQueue: Promise.resolve(),
    advanceProbe: async (_tabId: number) => {},
  };

  const earlyExitTimers = new Map<number, TimerHandle>();

  const { scheduleWorkerEarlyAdvance, clearWorkerEarlyAdvance } =
    createWorkerProbeTimers(earlyExitTimers, (tabId) =>
      runtime.advanceProbe(tabId),
    );

  function enqueueDetection<Value>(task: () => Promise<Value>): Promise<Value> {
    const result = runtime.detectionQueue.then(task);

    runtime.detectionQueue = result.then(
      () => undefined,
      () => undefined,
    );

    return result;
  }

  return {
    runtime,
    scheduleWorkerEarlyAdvance,
    clearWorkerEarlyAdvance,
    enqueueDetection,
    setAdvanceWorkerProbe: (advanceProbe: (tabId: number) => Promise<void>) => {
      runtime.advanceProbe = advanceProbe;
    },
  };
}
