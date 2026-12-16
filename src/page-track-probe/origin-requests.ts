import type {
  ApiTrackAttempt,
  DecodedEnvelopeResult,
  OriginFetchOutcome,
  ThrottleDecision,
} from "./types.ts";

interface OriginRateLimiterState {
  nextSlotAt: number;
  blockedUntil: number;
  consecutive429s: number;
  tripped: boolean;
}

interface OriginRequestDependencies {
  readonly nativeFetch: typeof fetch | null;
  readonly decodeApiTrackEnvelope: (
    body: string,
    topicId: string,
  ) => Promise<DecodedEnvelopeResult>;
}

const MINIMUM_RATE_LIMIT_COOLDOWN_MS = 1500;
const MAX_POLITE_RETRY_ATTEMPTS = 2;
const HTTP_TOO_MANY_REQUESTS_STATUS = 429;
const HTTP_SERVICE_UNAVAILABLE_STATUS = 503;

function waitMs(durationMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, durationMs);
  });
}

export function createOriginRequestService(
  dependencies: OriginRequestDependencies,
) {
  const { nativeFetch, decodeApiTrackEnvelope } = dependencies;
  const API_TRACK_PACE_MS = 550;
  const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 5000;
  const MAX_RATE_LIMIT_COOLDOWN_MS = 15000;

  const originRateLimiter: OriginRateLimiterState = {
    nextSlotAt: 0,
    blockedUntil: 0,
    consecutive429s: 0,
    tripped: false,
  };

  /**
   * Reserves the next polite request timestamp on the current origin so
   * sequential or concurrent workers never send bursts to rate-limited sites.
   */
  async function waitForOriginPaceSlot(minIntervalMs: number): Promise<void> {
    const now = Date.now();

    const earliest = Math.max(
      now,
      originRateLimiter.nextSlotAt,
      originRateLimiter.blockedUntil,
    );

    originRateLimiter.nextSlotAt = earliest + minIntervalMs;
    const waitDuration = earliest - now;

    if (waitDuration > 0) {
      await waitMs(waitDuration);
    }
  }

  /**
   * Parses an HTTP Retry-After header (seconds or HTTP-date) into bounded
   * milliseconds, defaulting to a conservative cooldown when omitted.
   */
  function retryAfterDelayMs(response: Response): number {
    const raw = response.headers?.get?.("retry-after")?.trim() || "";

    if (!raw) {
      return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
    }

    const seconds = Number(raw);

    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(
        MAX_RATE_LIMIT_COOLDOWN_MS,
        Math.max(MINIMUM_RATE_LIMIT_COOLDOWN_MS, Math.round(seconds * 1000)),
      );
    }

    const parsedDate = Date.parse(raw);

    if (!Number.isNaN(parsedDate)) {
      return Math.min(
        MAX_RATE_LIMIT_COOLDOWN_MS,
        Math.max(MINIMUM_RATE_LIMIT_COOLDOWN_MS, parsedDate - Date.now()),
      );
    }

    return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  }

  /**
   * Records a rate-limit response (HTTP 429/503). Allows at most one polite
   * retry after honoring Retry-After; trips the circuit breaker on repeated
   * throttling so the extension never hammers a rate-limited origin.
   */
  function recordOriginThrottle(response: Response): ThrottleDecision {
    originRateLimiter.consecutive429s += 1;
    const cooldownMs = retryAfterDelayMs(response);

    originRateLimiter.blockedUntil = Math.max(
      originRateLimiter.blockedUntil,
      Date.now() + cooldownMs,
    );

    if (originRateLimiter.consecutive429s >= 2) {
      originRateLimiter.tripped = true;

      return Object.freeze({ shouldRetry: false, cooldownMs });
    }

    return Object.freeze({ shouldRetry: true, cooldownMs });
  }

  /**
   * Executes a paced same-origin request with Retry-After backoff (1 polite
   * retry) and a 2-strike 429/503 circuit breaker shared across all track
   * adapters.
   */
  async function fetchOriginResponseWithBackoff(
    targetUrl: string,
    init: RequestInit,
    remainingAttempts = MAX_POLITE_RETRY_ATTEMPTS,
  ): Promise<OriginFetchOutcome> {
    if (originRateLimiter.tripped || remainingAttempts <= 0) {
      originRateLimiter.tripped = true;

      return Object.freeze({
        response: null,
        status: HTTP_TOO_MANY_REQUESTS_STATUS,
        rateLimited: true,
      });
    }

    await waitForOriginPaceSlot(API_TRACK_PACE_MS);

    try {
      const response = await (nativeFetch || fetch)(targetUrl, init);

      if (
        response.status === HTTP_TOO_MANY_REQUESTS_STATUS ||
        response.status === HTTP_SERVICE_UNAVAILABLE_STATUS
      ) {
        const throttle = recordOriginThrottle(response);

        if (!throttle.shouldRetry) {
          return Object.freeze({
            response: null,
            status: response.status,
            rateLimited: true,
          });
        }

        return fetchOriginResponseWithBackoff(
          targetUrl,
          init,
          remainingAttempts - 1,
        );
      }

      if (response.ok) {
        originRateLimiter.consecutive429s = 0;
      }

      return Object.freeze({
        response: response.ok ? response : null,
        status: response.status,
        rateLimited: false,
      });
    } catch {
      return Object.freeze({
        response: null,
        status: 0,
        rateLimited: false,
      });
    }
  }

  async function fetchApiTrackWithBackoff(
    targetUrl: string,
    credentialsMode: RequestCredentials,
    headers: Readonly<Record<string, string>>,
    topicId: string,
  ): Promise<ApiTrackAttempt> {
    const outcome = await fetchOriginResponseWithBackoff(targetUrl, {
      cache: "no-store",
      credentials: credentialsMode,
      headers,
    });

    if (!outcome.response) {
      return Object.freeze({
        ok: false,
        status: outcome.status,
        rateLimited: outcome.rateLimited,
        stream: null,
      });
    }

    try {
      const decoded = await decodeApiTrackEnvelope(
        await outcome.response.text(),
        topicId,
      );

      return Object.freeze({
        ok: decoded.validEnvelope,
        status: outcome.status,
        rateLimited: false,
        stream: decoded.validEnvelope ? decoded.stream : null,
      });
    } catch {
      return Object.freeze({
        ok: false,
        status: 0,
        rateLimited: false,
        stream: null,
      });
    }
  }

  return Object.freeze({
    originRateLimiter,
    fetchOriginResponseWithBackoff,
    fetchApiTrackWithBackoff,
  });
}
