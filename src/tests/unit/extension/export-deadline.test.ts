import { afterEach, describe, expect, test, vi } from "vitest";
import { withExportDeadline } from "../../../app/export-deadline.ts";

afterEach(() => {
  vi.useRealTimers();
});

describe("diagram export deadlines", () => {
  test("times out an unresponsive export and cancels its requests", async () => {
    vi.useFakeTimers();
    const attempt = { signal: null as AbortSignal | null };

    const pending = withExportDeadline(
      new AbortController().signal,
      (signal) => {
        attempt.signal = signal;

        return new Promise<never>(() => {});
      },
    );

    const assertion = expect(pending).rejects.toThrow(
      "Diagram export timed out.",
    );

    await vi.advanceTimersByTimeAsync(90_000);
    await assertion;
    expect(attempt.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("propagates cancellation immediately and clears the deadline", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();

    const pending = withExportDeadline(
      controller.signal,
      () => new Promise<never>(() => {}),
    );

    const assertion = expect(pending).rejects.toMatchObject({
      name: "AbortError",
    });

    controller.abort();
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  test("clears the deadline after a successful export", async () => {
    vi.useFakeTimers();

    await expect(
      withExportDeadline(new AbortController().signal, async () => "<svg/>"),
    ).resolves.toBe("<svg/>");

    expect(vi.getTimerCount()).toBe(0);
  });
});
