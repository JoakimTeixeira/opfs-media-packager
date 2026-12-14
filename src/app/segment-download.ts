import { errorMessageOf, isAbortError } from "../download-display.ts";
import { parseHlsManifest, type MediaSegment } from "../hls-parser.ts";
import { segmentRetryDelayMs } from "../lib/downloads/large-file-remux.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import type { ThrownValue } from "../lib/security/external-values.ts";
import {
  decodeSubtitleBytes,
  repairDoubleEncodedUtf8,
} from "../lib/subtitles/subtitle-encoding.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";

interface SourcePageFetchResponse {
  readonly handled: boolean;
  readonly status: number;
  readonly body: string;
  readonly error?: string;
}

type SegmentFetchOutcome =
  | { readonly bytes: Uint8Array; readonly fatal: false }
  | {
      readonly bytes?: undefined;
      readonly error: Error;
      readonly fatal: boolean;
      readonly status?: number;
      readonly retryAfter?: string | null;
    };

interface SegmentRetryState {
  transientAttempts: number;
  rateLimitRetries: number;
  totalAttempts: number;
  lastError: ThrownValue;
}

interface SegmentDownloaderDependencies {
  readonly fetchFromSourcePage: (
    url: string,
    responseType: "text" | "bytes",
    allowSameOrigin?: boolean,
  ) => Promise<SourcePageFetchResponse | null>;
  readonly fetchDirectMedia: (
    safeUrl: string,
    signal: AbortSignal,
    headers?: HeadersInit,
  ) => Promise<Response>;
  readonly getSourcePage: () => {
    readonly tabId: number | null;
    readonly url: string;
  };
  readonly throwIfAborted: (signal: AbortSignal) => void;
  readonly bytesFromBase64: (value: string) => Uint8Array;
  readonly isSameOriginUrl: (targetUrl: string, sourceUrl: string) => boolean;
}

function withAttemptTimeout(
  parentSignal: AbortSignal,
  timeoutMs: number,
): {
  readonly signal: AbortSignal;
  readonly isTimedOut: () => boolean;
  readonly cleanup: () => void;
} {
  const timeoutController = new AbortController();
  const state = { timedOut: false };

  const onParentAbort = (): void => {
    timeoutController.abort();
  };

  if (parentSignal.aborted) timeoutController.abort();

  if (!parentSignal.aborted) {
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }

  const timer = setTimeout(() => {
    state.timedOut = true;
    timeoutController.abort();
  }, timeoutMs);

  return {
    signal: timeoutController.signal,
    isTimedOut: () => state.timedOut && !parentSignal.aborted,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal.removeEventListener("abort", onParentAbort);
    },
  };
}

function waitWithAbort(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };

    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);

    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function isRateLimited(status: number | undefined): status is 429 | 503 {
  return status === 429 || status === 503;
}

export function nextSegmentRetryDelay(
  outcome: Exclude<SegmentFetchOutcome, { readonly bytes: Uint8Array }>,
  retryState: SegmentRetryState,
  onBackoff?: (status: number) => void,
): number | null {
  retryState.lastError = outcome.error;

  if (outcome.fatal && isRateLimited(outcome.status)) {
    if (retryState.rateLimitRetries >= 2) return null;

    retryState.rateLimitRetries += 1;
    onBackoff?.(outcome.status);

    return segmentRetryDelayMs(
      retryState.rateLimitRetries,
      outcome.status,
      outcome.retryAfter,
    );
  }

  if (outcome.fatal) return null;

  retryState.transientAttempts += 1;
  if (retryState.transientAttempts >= 6) return null;

  return segmentRetryDelayMs(retryState.transientAttempts);
}

export function createSegmentDownloader(
  dependencies: SegmentDownloaderDependencies,
): {
  readonly fetchSegment: (
    segment: MediaSegment,
    signal: AbortSignal,
    onBackoff?: (status: number) => void,
  ) => Promise<Uint8Array>;
  readonly fetchSegmentGroup: (
    segments: readonly MediaSegment[],
    signal: AbortSignal,
    onBackoff?: (status: number) => void,
  ) => Promise<Uint8Array[]>;
  readonly subtitleText: (
    track: KnownSubtitleTrack,
    signal: AbortSignal,
  ) => Promise<string>;
} {
  const {
    fetchFromSourcePage,
    fetchDirectMedia,
    getSourcePage,
    throwIfAborted,
    bytesFromBase64,
    isSameOriginUrl,
  } = dependencies;

  const attemptSegmentFetch = async (
    safeUrl: string,
    headers: HeadersInit | undefined,
    signal: AbortSignal,
  ): Promise<SegmentFetchOutcome> => {
    const sourceResponse = await fetchFromSourcePage(safeUrl, "bytes");

    if (sourceResponse) {
      if (sourceResponse.status >= 200 && sourceResponse.status < 300) {
        return { bytes: bytesFromBase64(sourceResponse.body), fatal: false };
      }

      return {
        error: new Error(`HTTP ${sourceResponse.status}`),
        fatal: [401, 403, 404, 429, 503].includes(sourceResponse.status),
        status: sourceResponse.status,
      };
    }

    const attemptTimeout = withAttemptTimeout(signal, 25000);

    try {
      const response = await fetchDirectMedia(
        safeUrl,
        attemptTimeout.signal,
        headers,
      );

      if (response.ok) {
        return {
          bytes: new Uint8Array(await response.arrayBuffer()),
          fatal: false,
        };
      }

      return {
        error: new Error(`HTTP ${response.status}`),
        fatal: [401, 403, 404, 429, 503].includes(response.status),
        status: response.status,
        retryAfter: response.headers.get("retry-after"),
      };
    } catch (error) {
      if (attemptTimeout.isTimedOut()) {
        return {
          error: new Error("Segment request timed out."),
          fatal: false,
        };
      }

      throw error;
    } finally {
      attemptTimeout.cleanup();
    }
  };

  const fetchSegment = async (
    segment: MediaSegment,
    signal: AbortSignal,
    onBackoff?: (status: number) => void,
  ): Promise<Uint8Array> => {
    const safeUrl = safeMediaUrl(segment.uri);

    if (!safeUrl) throw new Error("Unsafe segment URL.");
    const headers = segment.range ? { Range: segment.range.header } : undefined;

    const retryState: SegmentRetryState = {
      transientAttempts: 0,
      rateLimitRetries: 0,
      totalAttempts: 0,
      lastError: undefined,
    };

    while (retryState.totalAttempts < 8) {
      throwIfAborted(signal);
      retryState.totalAttempts += 1;

      try {
        const outcome = await attemptSegmentFetch(safeUrl, headers, signal);

        if (outcome.bytes) return outcome.bytes;

        const delayMs = nextSegmentRetryDelay(outcome, retryState, onBackoff);

        if (delayMs === null) break;
        await waitWithAbort(delayMs, signal);
      } catch (error) {
        if (signal.aborted || isAbortError(error)) throw error;
        retryState.lastError = error;
        retryState.transientAttempts += 1;
        if (retryState.transientAttempts >= 6) break;

        await waitWithAbort(
          segmentRetryDelayMs(retryState.transientAttempts),
          signal,
        );
      }
    }

    throw new Error(
      `Segment ${segment.sequence ?? "init"} failed after ${retryState.totalAttempts} attempts: ${errorMessageOf(retryState.lastError) || "network error"}.`,
    );
  };

  const fetchSegmentGroup = async (
    segments: readonly MediaSegment[],
    signal: AbortSignal,
    onBackoff?: (status: number) => void,
  ): Promise<Uint8Array[]> =>
    Promise.all(
      segments.map((segment) => fetchSegment(segment, signal, onBackoff)),
    );

  const retryUnauthorizedSameOriginSubtitle = async (
    safeUrl: string,
    status: number,
    label: string,
  ): Promise<string> => {
    const sourcePage = getSourcePage();

    if (
      (status !== 401 && status !== 403) ||
      !Number.isSafeInteger(sourcePage.tabId) ||
      !isSameOriginUrl(safeUrl, sourcePage.url)
    ) {
      throw new Error(`${label} failed: HTTP ${status}.`);
    }

    const pageRetry = await fetchFromSourcePage(safeUrl, "bytes", true).catch(
      () => null,
    );

    if (pageRetry && pageRetry.status >= 200 && pageRetry.status < 300) {
      return decodeSubtitleBytes(bytesFromBase64(pageRetry.body));
    }

    const retryStatus =
      pageRetry && pageRetry.status > 0 ? pageRetry.status : status;

    throw new Error(`${label} failed: HTTP ${retryStatus}.`);
  };

  const fetchDecodedSubtitleText = async (
    safeUrl: string,
    signal: AbortSignal,
    label: string,
  ): Promise<string> => {
    const sourceResponse = await fetchFromSourcePage(safeUrl, "bytes");

    if (sourceResponse) {
      if (sourceResponse.status < 200 || sourceResponse.status >= 300) {
        throw new Error(`${label} failed: HTTP ${sourceResponse.status}.`);
      }

      return decodeSubtitleBytes(bytesFromBase64(sourceResponse.body));
    }

    const response = await fetchDirectMedia(safeUrl, signal);

    if (!response.ok) {
      return retryUnauthorizedSameOriginSubtitle(
        safeUrl,
        response.status,
        label,
      );
    }

    return decodeSubtitleBytes(new Uint8Array(await response.arrayBuffer()));
  };

  const subtitleText = async (
    track: KnownSubtitleTrack,
    signal: AbortSignal,
  ): Promise<string> => {
    const safeTrackUrl = safeMediaUrl(track.url);

    if (!safeTrackUrl) throw new Error("Unsafe subtitle URL.");

    const first = await fetchDecodedSubtitleText(
      safeTrackUrl,
      signal,
      "Subtitle request",
    );

    if (!first.trimStart().startsWith("#EXTM3U")) {
      return repairDoubleEncodedUtf8(first);
    }

    const subtitleManifest = parseHlsManifest(first, safeTrackUrl);

    if (subtitleManifest.type !== "media") {
      throw new Error("Nested subtitle manifests are not supported.");
    }

    const parts = await Promise.all(
      subtitleManifest.segments.map(async (segment) => {
        const safeSegmentUrl = safeMediaUrl(segment.uri);

        if (!safeSegmentUrl) throw new Error("Unsafe subtitle segment URL.");

        return fetchDecodedSubtitleText(
          safeSegmentUrl,
          signal,
          "Subtitle segment",
        );
      }),
    );

    const joined = parts
      .map((part, index) =>
        index ? part.replace(/^WEBVTT[^\n]*\r?\n?/i, "") : part,
      )
      .join("\n");

    return repairDoubleEncodedUtf8(joined);
  };

  return { fetchSegment, fetchSegmentGroup, subtitleText };
}
