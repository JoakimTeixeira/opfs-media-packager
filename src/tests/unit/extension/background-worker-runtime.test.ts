import { createWorkerRuntime } from "../../../background/worker-runtime.ts";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
});

test("should advance a worker through the callback registered after timer setup", async () => {
  vi.useFakeTimers();

  const workerRuntime = createWorkerRuntime();
  const advanceWorker = vi.fn(async () => {});

  workerRuntime.setAdvanceWorkerProbe(advanceWorker);
  workerRuntime.scheduleWorkerEarlyAdvance(73, 20);

  await vi.advanceTimersByTimeAsync(20);

  expect(advanceWorker).toHaveBeenCalledExactlyOnceWith(73);
});

test("should keep the detection queue usable after one task rejects", async () => {
  const workerRuntime = createWorkerRuntime();

  await expect(
    workerRuntime.enqueueDetection(async () => {
      throw new Error("probe failed");
    }),
  ).rejects.toThrow("probe failed");

  await expect(
    workerRuntime.enqueueDetection(async () => "probe completed"),
  ).resolves.toBe("probe completed");
});
