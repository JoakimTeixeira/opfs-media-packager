import { describe, expect, test, vi } from "vitest";
import {
  isFatalSegmentHttpStatus,
  nextSegmentRetryDelay,
} from "../../../app/segment-download-policy.ts";

const retryState = () => ({
  transientAttempts: 0,
  rateLimitRetries: 0,
  totalAttempts: 0,
  lastError: new Error("No segment attempt has failed."),
});

describe("video segment retry policy", () => {
  test.each([401, 403, 404, 429, 503])(
    "should stop retrying after fatal HTTP status %i",
    (status) => {
      expect(isFatalSegmentHttpStatus(status)).toBe(true);
    },
  );

  test("should keep retrying after a temporary server error", () => {
    expect(isFatalSegmentHttpStatus(500)).toBe(false);
  });

  test("should stop after the transient retry budget is exhausted", () => {
    const state = retryState();

    const outcome = {
      kind: "failure" as const,
      error: new Error("Temporary network failure"),
      fatal: false,
    };

    expect(nextSegmentRetryDelay(outcome, state)).toBe(750);
    expect(nextSegmentRetryDelay(outcome, state)).toBe(1500);
    expect(nextSegmentRetryDelay(outcome, state)).toBe(3000);
    expect(nextSegmentRetryDelay(outcome, state)).toBe(5000);
    expect(nextSegmentRetryDelay(outcome, state)).toBe(8000);
    expect(nextSegmentRetryDelay(outcome, state)).toBeNull();
    expect(state.transientAttempts).toBe(6);
  });

  test("should retry rate limits with the server delay and stop after two retries", () => {
    const state = retryState();
    const backoff = vi.fn();

    const outcome = {
      kind: "failure" as const,
      error: new Error("HTTP 429"),
      fatal: true,
      status: 429,
      retryAfter: "3",
    };

    expect(nextSegmentRetryDelay(outcome, state, backoff)).toBe(3000);
    expect(nextSegmentRetryDelay(outcome, state, backoff)).toBe(3000);
    expect(nextSegmentRetryDelay(outcome, state, backoff)).toBeNull();
    expect(backoff).toHaveBeenCalledTimes(2);
    expect(state.rateLimitRetries).toBe(2);
  });

  test("should stop immediately for a fatal response outside rate limits", () => {
    const state = retryState();

    expect(
      nextSegmentRetryDelay(
        {
          kind: "failure",
          error: new Error("HTTP 404"),
          fatal: true,
          status: 404,
        },
        state,
      ),
    ).toBeNull();

    expect(state.transientAttempts).toBe(0);
    expect(state.rateLimitRetries).toBe(0);
  });
});
