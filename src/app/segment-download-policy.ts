import { segmentRetryDelayMs } from "../lib/downloads/large-file-remux.ts";
import type {
  SegmentFetchOutcome,
  SegmentRetryState,
} from "./segment-download-types.ts";

export const MAX_TRANSIENT_SEGMENT_ATTEMPTS = 6;
export const MAX_TOTAL_SEGMENT_ATTEMPTS = 8;
export const SEGMENT_REQUEST_TIMEOUT_MS = 25000;

const HTTP_SUCCESS_MINIMUM = 200;
const HTTP_SUCCESS_EXCLUSIVE_MAXIMUM = 300;
const HTTP_STATUS_UNAUTHORIZED = 401;
const HTTP_STATUS_FORBIDDEN = 403;
const HTTP_STATUS_NOT_FOUND = 404;
const HTTP_STATUS_TOO_MANY_REQUESTS = 429;
const HTTP_STATUS_SERVICE_UNAVAILABLE = 503;

type RateLimitedHttpStatus =
  typeof HTTP_STATUS_TOO_MANY_REQUESTS | typeof HTTP_STATUS_SERVICE_UNAVAILABLE;

const RATE_LIMITED_HTTP_STATUSES = new Set([
  HTTP_STATUS_TOO_MANY_REQUESTS,
  HTTP_STATUS_SERVICE_UNAVAILABLE,
]);

const FATAL_SEGMENT_HTTP_STATUSES = new Set([
  HTTP_STATUS_UNAUTHORIZED,
  HTTP_STATUS_FORBIDDEN,
  HTTP_STATUS_NOT_FOUND,
  ...RATE_LIMITED_HTTP_STATUSES,
]);

export function isSuccessfulHttpStatus(status: number): boolean {
  return (
    status >= HTTP_SUCCESS_MINIMUM && status < HTTP_SUCCESS_EXCLUSIVE_MAXIMUM
  );
}

export function isFatalSegmentHttpStatus(status: number): boolean {
  return FATAL_SEGMENT_HTTP_STATUSES.has(status);
}

export function isUnauthorizedSegmentHttpStatus(status: number): boolean {
  return (
    status === HTTP_STATUS_UNAUTHORIZED || status === HTTP_STATUS_FORBIDDEN
  );
}

function isRateLimited(
  status: number | undefined,
): status is RateLimitedHttpStatus {
  return status !== undefined && RATE_LIMITED_HTTP_STATUSES.has(status);
}

export function nextSegmentRetryDelay(
  outcome: Exclude<SegmentFetchOutcome, { readonly bytes: Uint8Array }>,
  retryState: SegmentRetryState,
  onBackoff?: (status: number) => void,
): number | null {
  retryState.lastError = outcome.error;

  if (outcome.fatal && isRateLimited(outcome.status)) {
    if (retryState.rateLimitRetries >= 2) {
      return null;
    }

    retryState.rateLimitRetries += 1;
    onBackoff?.(outcome.status);

    return segmentRetryDelayMs(
      retryState.rateLimitRetries,
      outcome.status,
      outcome.retryAfter,
    );
  }

  if (outcome.fatal) {
    return null;
  }

  retryState.transientAttempts += 1;

  if (retryState.transientAttempts >= MAX_TRANSIENT_SEGMENT_ATTEMPTS) {
    return null;
  }

  return segmentRetryDelayMs(retryState.transientAttempts);
}
