import {
  embedPlayerAuthorizationRule,
  normalizeEmbedPlayerUrl,
  type EmbedAuthorizationRule,
} from "../lib/media/embed-player.ts";

const DEFAULT_EMBED_FETCH_PACE_MS = 250;
const MAX_EMBED_FETCH_ATTEMPTS = 3;
const MIN_EMBED_RETRY_DELAY_MS = 500;
const MAX_EMBED_RETRY_DELAY_MS = 10_000;
const BASE_EMBED_RETRY_DELAY_MS = 1000;
const MILLISECONDS_PER_SECOND = 1000;

const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_BAD_GATEWAY = 502;
const HTTP_SERVICE_UNAVAILABLE = 503;
const HTTP_GATEWAY_TIMEOUT = 504;

const RETRYABLE_EMBED_STATUSES: ReadonlySet<number> = new Set([
  HTTP_TOO_MANY_REQUESTS,
  HTTP_BAD_GATEWAY,
  HTTP_SERVICE_UNAVAILABLE,
  HTTP_GATEWAY_TIMEOUT,
]);

interface EmbedFetchScheduleState {
  nextSlotAt: number;
}

interface EmbedFetchSchedule {
  readonly state: EmbedFetchScheduleState;
  readonly fetchPaceMs: number;
  readonly waitMs: (durationMs: number) => Promise<void>;
}

function defaultEmbedWaitMs(durationMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, durationMs);
  });
}

export function createEmbedFetchSchedule(
  fetchPaceMs = DEFAULT_EMBED_FETCH_PACE_MS,
  waitMs: (durationMs: number) => Promise<void> = defaultEmbedWaitMs,
): EmbedFetchSchedule {
  return Object.freeze({ state: { nextSlotAt: 0 }, fetchPaceMs, waitMs });
}

function isRetryableEmbedStatus(status: number): boolean {
  return RETRYABLE_EMBED_STATUSES.has(status);
}

function parseRetryAfterMs(response: Response | null, attempt: number): number {
  const fallback = Math.min(
    MAX_EMBED_RETRY_DELAY_MS,
    BASE_EMBED_RETRY_DELAY_MS * attempt,
  );

  const raw = response?.headers?.get?.("retry-after")?.trim() || "";

  if (!raw) {
    return fallback;
  }

  const seconds = Number(raw);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(
      MAX_EMBED_RETRY_DELAY_MS,
      Math.max(
        MIN_EMBED_RETRY_DELAY_MS,
        Math.round(seconds * MILLISECONDS_PER_SECOND),
      ),
    );
  }

  const parsedDate = Date.parse(raw);

  if (!Number.isNaN(parsedDate)) {
    return Math.min(
      MAX_EMBED_RETRY_DELAY_MS,
      Math.max(MIN_EMBED_RETRY_DELAY_MS, parsedDate - Date.now()),
    );
  }

  return fallback;
}

async function waitForEmbedFetchSlot(
  schedule: EmbedFetchSchedule,
): Promise<void> {
  if (schedule.fetchPaceMs <= 0) {
    return;
  }

  const now = Date.now();
  const earliest = Math.max(now, schedule.state.nextSlotAt);

  schedule.state.nextSlotAt = earliest + schedule.fetchPaceMs;

  if (earliest > now) {
    await schedule.waitMs(earliest - now);
  }
}

async function fetchWithEmbedRetry(
  targetUrl: string,
  schedule: EmbedFetchSchedule,
  attempt = 1,
): Promise<Response | null> {
  await waitForEmbedFetchSlot(schedule);

  const response = await fetch(targetUrl, {
    cache: "no-store",
    credentials: "omit",
    redirect: "follow",
  }).catch(() => null);

  if (response?.ok) {
    return response;
  }

  const shouldRetry =
    attempt < MAX_EMBED_FETCH_ATTEMPTS &&
    (!response || isRetryableEmbedStatus(response.status));

  if (!shouldRetry) {
    return null;
  }

  const delayMs = parseRetryAfterMs(response, attempt);

  schedule.state.nextSlotAt = Math.max(
    schedule.state.nextSlotAt,
    Date.now() + delayMs,
  );

  await schedule.waitMs(delayMs);

  return fetchWithEmbedRetry(targetUrl, schedule, attempt + 1);
}

export async function fetchEmbedPlayerDocument(
  targetUrl: string,
  sourceUrl: string,
  ruleId: number,
  toMutableSessionRule: (
    rule: EmbedAuthorizationRule,
    ruleId: number,
  ) => chrome.declarativeNetRequest.Rule,
  schedule: EmbedFetchSchedule,
): Promise<{ readonly finalUrl: string; readonly htmlText: string } | null> {
  const rule = embedPlayerAuthorizationRule(
    targetUrl,
    sourceUrl,
    chrome.runtime.id,
    ruleId,
  );

  if (rule) {
    await chrome.declarativeNetRequest
      .updateSessionRules({
        removeRuleIds: [ruleId],
        addRules: [toMutableSessionRule(rule, ruleId)],
      })
      .catch(() => {});
  }

  try {
    const response = await fetchWithEmbedRetry(targetUrl, schedule);

    if (!response) {
      return null;
    }

    const finalUrl = normalizeEmbedPlayerUrl(response.url) || targetUrl;

    return { finalUrl, htmlText: await response.text() };
  } finally {
    if (rule) {
      await chrome.declarativeNetRequest
        .updateSessionRules({ removeRuleIds: [ruleId] })
        .catch(() => {});
    }
  }
}
