import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TRANSIENT_RETRY_DELAY_MS,
  isTransientDownloadError,
  retryTransientDownload,
  waitWithAbort,
} from "../../../../lib/downloads/transient-retry.ts";

describe("isTransientDownloadError", () => {
  it("treats aborts and cancellations as non-transient", () => {
    expect(
      isTransientDownloadError(new DOMException("Cancelled", "AbortError")),
    ).toBe(false);

    expect(isTransientDownloadError(new Error("Request aborted"))).toBe(false);
    expect(isTransientDownloadError("Download canceled")).toBe(false);
  });

  it("treats permanent HTTP and validation errors as non-transient", () => {
    expect(
      isTransientDownloadError(new Error("Document request failed: HTTP 404.")),
    ).toBe(false);

    expect(isTransientDownloadError(new Error("HTTP 403 Forbidden"))).toBe(
      false,
    );

    expect(isTransientDownloadError(new Error("HTTP 401 Unauthorized"))).toBe(
      false,
    );

    expect(isTransientDownloadError(new Error("Unsafe document URL."))).toBe(
      false,
    );

    expect(isTransientDownloadError(new Error("Invalid pdf payload."))).toBe(
      false,
    );

    expect(isTransientDownloadError(new Error("Empty slide deck PDF."))).toBe(
      false,
    );
  });

  it("treats transient network and server errors as retryable", () => {
    expect(isTransientDownloadError(new Error("Network failure"))).toBe(true);

    expect(isTransientDownloadError(new Error("HTTP 502 Bad Gateway"))).toBe(
      true,
    );

    expect(isTransientDownloadError(new Error("HTTP 429"))).toBe(true);
    expect(isTransientDownloadError("Temporary socket hangup")).toBe(true);
    expect(isTransientDownloadError(null)).toBe(true);
  });
});

describe("waitWithAbort", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves immediately when delay is zero or waits for the timer", async () => {
    await expect(waitWithAbort(0)).resolves.toBeUndefined();

    vi.useFakeTimers();
    const pending = waitWithAbort(DEFAULT_TRANSIENT_RETRY_DELAY_MS);

    vi.advanceTimersByTime(DEFAULT_TRANSIENT_RETRY_DELAY_MS);
    await expect(pending).resolves.toBeUndefined();
  });

  it("rejects immediately when already aborted or when aborted while waiting", async () => {
    const alreadyAborted = new AbortController();

    alreadyAborted.abort();

    await expect(waitWithAbort(100, alreadyAborted.signal)).rejects.toThrow(
      "Download cancelled",
    );

    vi.useFakeTimers();
    const controller = new AbortController();
    const pending = waitWithAbort(500, controller.signal);

    controller.abort();
    await expect(pending).rejects.toThrow("Download cancelled");
  });
});

describe("retryTransientDownload", () => {
  it("retries once on a transient error and invokes onRetry", async () => {
    const wait = vi.fn(async () => {});
    const onRetry = vi.fn();
    const state = { attempts: 0 };

    const result = await retryTransientDownload(
      async () => {
        state.attempts += 1;

        if (state.attempts === 1) {
          throw new Error("HTTP 503 Service Unavailable");
        }

        return "ok";
      },
      { delayMs: 25, wait, onRetry },
    );

    expect(result).toBe("ok");
    expect(state.attempts).toBe(2);
    expect(wait).toHaveBeenCalledWith(25, undefined);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("does not retry permanent errors or aborted signals", async () => {
    const wait = vi.fn(async () => {});

    const task = vi.fn(async () => {
      throw new Error("HTTP 404 Not Found");
    });

    await expect(retryTransientDownload(task, { wait })).rejects.toThrow("404");
    expect(task).toHaveBeenCalledOnce();
    expect(wait).not.toHaveBeenCalled();

    const controller = new AbortController();

    controller.abort();

    await expect(
      retryTransientDownload(task, { signal: controller.signal, wait }),
    ).rejects.toThrow("Download cancelled");
  });

  it("rethrows the final error after exhausting retries", async () => {
    const wait = vi.fn(async () => {});

    const task = vi.fn(async () => {
      throw new Error("Network reset");
    });

    await expect(
      retryTransientDownload(task, { maxRetries: 1, delayMs: 10, wait }),
    ).rejects.toThrow("Network reset");

    expect(task).toHaveBeenCalledTimes(2);
  });

  it("throws when maxRetries is somehow negative and loop does not execute", async () => {
    // Math.max(0, maxRetries) always ensures at least one attempt;
    // verify zero maxRetries performs exactly one attempt with no wait.
    const wait = vi.fn(async () => {});

    const task = vi.fn(async () => {
      throw new Error("Socket reset");
    });

    await expect(
      retryTransientDownload(task, { maxRetries: -1, wait }),
    ).rejects.toThrow("Socket reset");

    expect(task).toHaveBeenCalledOnce();
    expect(wait).not.toHaveBeenCalled();
  });
});
