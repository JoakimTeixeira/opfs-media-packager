import { errorMessageOf, isAbortError } from "../download-display.ts";
import { parseHlsManifest, type MediaSegment } from "../hls-parser.ts";
import { segmentRetryDelayMs } from "../lib/downloads/large-file-remux.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import {
  decodeSubtitleBytes,
  repairDoubleEncodedUtf8,
} from "../lib/subtitles/subtitle-encoding.ts";
import {
  isFatalSegmentHttpStatus,
  isSuccessfulHttpStatus,
  isUnauthorizedSegmentHttpStatus,
  MAX_TOTAL_SEGMENT_ATTEMPTS,
  MAX_TRANSIENT_SEGMENT_ATTEMPTS,
  nextSegmentRetryDelay,
  SEGMENT_REQUEST_TIMEOUT_MS,
} from "./segment-download-policy.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import type {
  SegmentDownloaderDependencies,
  SegmentFetchOutcome,
  SegmentRetryState,
} from "./segment-download-types.ts";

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

  if (parentSignal.aborted) {
    timeoutController.abort();
  }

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

async function fetchSubtitleText(
  dependencies: SegmentDownloaderDependencies,
  track: KnownSubtitleTrack,
  signal: AbortSignal,
): Promise<string> {
  const {
    fetchFromSourcePage,
    fetchDirectMedia,
    getSourcePage,
    bytesFromBase64,
    isSameOriginUrl,
  } = dependencies;

  const retryUnauthorizedSameOrigin = async (
    safeUrl: string,
    status: number,
    label: string,
  ): Promise<string> => {
    const sourcePage = getSourcePage();

    if (
      !isUnauthorizedSegmentHttpStatus(status) ||
      !Number.isSafeInteger(sourcePage.tabId) ||
      !isSameOriginUrl(safeUrl, sourcePage.url)
    ) {
      throw new Error(`${label} failed: HTTP ${status}.`);
    }

    const pageRetry = await fetchFromSourcePage(safeUrl, "bytes", true).catch(
      () => null,
    );

    if (pageRetry && isSuccessfulHttpStatus(pageRetry.status)) {
      return decodeSubtitleBytes(bytesFromBase64(pageRetry.body));
    }

    const retryStatus =
      pageRetry && pageRetry.status > 0 ? pageRetry.status : status;

    throw new Error(`${label} failed: HTTP ${retryStatus}.`);
  };

  const fetchDecodedText = async (
    safeUrl: string,
    requestSignal: AbortSignal,
    label: string,
  ): Promise<string> => {
    const sourceResponse = await fetchFromSourcePage(safeUrl, "bytes");

    if (sourceResponse) {
      if (!isSuccessfulHttpStatus(sourceResponse.status)) {
        throw new Error(`${label} failed: HTTP ${sourceResponse.status}.`);
      }

      return decodeSubtitleBytes(bytesFromBase64(sourceResponse.body));
    }

    const response = await fetchDirectMedia(safeUrl, requestSignal);

    if (!response.ok) {
      return retryUnauthorizedSameOrigin(safeUrl, response.status, label);
    }

    return decodeSubtitleBytes(new Uint8Array(await response.arrayBuffer()));
  };

  const safeTrackUrl = safeMediaUrl(track.url);

  if (!safeTrackUrl) {
    throw new Error("Unsafe subtitle URL.");
  }

  const first = await fetchDecodedText(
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

      if (!safeSegmentUrl) {
        throw new Error("Unsafe subtitle segment URL.");
      }

      return fetchDecodedText(safeSegmentUrl, signal, "Subtitle segment");
    }),
  );

  const joined = parts
    .map((part, index) =>
      index ? part.replace(/^WEBVTT[^\n]*\r?\n?/i, "") : part,
    )
    .join("\n");

  return repairDoubleEncodedUtf8(joined);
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
    throwIfAborted,
    bytesFromBase64,
  } = dependencies;

  const attemptSegmentFetch = async (
    safeUrl: string,
    headers: HeadersInit | undefined,
    signal: AbortSignal,
  ): Promise<SegmentFetchOutcome> => {
    const sourceResponse = await fetchFromSourcePage(safeUrl, "bytes");

    if (sourceResponse) {
      if (isSuccessfulHttpStatus(sourceResponse.status)) {
        return { kind: "success", bytes: bytesFromBase64(sourceResponse.body) };
      }

      return {
        kind: "failure",
        error: new Error(`HTTP ${sourceResponse.status}`),
        fatal: isFatalSegmentHttpStatus(sourceResponse.status),
        status: sourceResponse.status,
      };
    }

    const attemptTimeout = withAttemptTimeout(
      signal,
      SEGMENT_REQUEST_TIMEOUT_MS,
    );

    try {
      const response = await fetchDirectMedia(
        safeUrl,
        attemptTimeout.signal,
        headers,
      );

      if (response.ok) {
        return {
          kind: "success",
          bytes: new Uint8Array(await response.arrayBuffer()),
        };
      }

      return {
        kind: "failure",
        error: new Error(`HTTP ${response.status}`),
        fatal: isFatalSegmentHttpStatus(response.status),
        status: response.status,
        retryAfter: response.headers.get("retry-after"),
      };
    } catch (error) {
      if (attemptTimeout.isTimedOut()) {
        return {
          kind: "failure",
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

    if (!safeUrl) {
      throw new Error("Unsafe segment URL.");
    }

    const headers = segment.range ? { Range: segment.range.header } : undefined;

    const retryState: SegmentRetryState = {
      transientAttempts: 0,
      rateLimitRetries: 0,
      totalAttempts: 0,
      lastError: null,
    };

    while (retryState.totalAttempts < MAX_TOTAL_SEGMENT_ATTEMPTS) {
      throwIfAborted(signal);
      retryState.totalAttempts += 1;

      try {
        const outcome = await attemptSegmentFetch(safeUrl, headers, signal);

        if (outcome.kind === "success") {
          return outcome.bytes;
        }

        const delayMs = nextSegmentRetryDelay(outcome, retryState, onBackoff);

        if (delayMs === null) {
          break;
        }

        await waitWithAbort(delayMs, signal);
      } catch (error) {
        if (signal.aborted || isAbortError(error)) {
          throw error;
        }

        retryState.lastError = error;
        retryState.transientAttempts += 1;

        if (retryState.transientAttempts >= MAX_TRANSIENT_SEGMENT_ATTEMPTS) {
          break;
        }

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

  return {
    fetchSegment,
    fetchSegmentGroup,
    subtitleText: (track, signal) =>
      fetchSubtitleText(dependencies, track, signal),
  };
}
