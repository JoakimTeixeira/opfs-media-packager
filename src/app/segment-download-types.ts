import type { ThrownValue } from "../lib/security/external-values.ts";

interface SourcePageFetchResponse {
  readonly handled: boolean;
  readonly status: number;
  readonly body: string;
  readonly error?: string;
}

export type SegmentFetchOutcome =
  | { readonly bytes: Uint8Array; readonly fatal: false }
  | {
      readonly bytes?: undefined;
      readonly error: Error;
      readonly fatal: boolean;
      readonly status?: number;
      readonly retryAfter?: string | null;
    };

export interface SegmentRetryState {
  transientAttempts: number;
  rateLimitRetries: number;
  totalAttempts: number;
  lastError: ThrownValue;
}

export interface SegmentDownloaderDependencies {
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
