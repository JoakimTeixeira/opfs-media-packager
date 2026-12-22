export const DEFAULT_TRANSIENT_RETRY_DELAY_MS = 800;
export const MAX_ASSET_DOWNLOAD_RETRIES = 3;

const CANCELLED_MESSAGE = "Download cancelled";

const PERMANENT_HTTP_PATTERN =
  /\b(?:400|401|403|404|410|Forbidden|Unauthorized|Not Found)\b/i;

const PERMANENT_PREFIX_PATTERN = /^(?:Unsafe|Invalid|Empty)\b/i;

const ABORT_ERROR_PATTERN = /\b(?:abort(?:ed)?|canceled|cancelled)\b/i;

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return typeof error === "string" ? error : "";
}

function isAbortFailure(error: unknown): boolean {
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "AbortError"
  ) {
    return true;
  }

  return ABORT_ERROR_PATTERN.test(errorMessage(error));
}

export function isRetryableAssetError(error: unknown): boolean {
  return !isAbortFailure(error);
}

export function isTransientDownloadError(error: unknown): boolean {
  if (isAbortFailure(error)) {
    return false;
  }

  const message = errorMessage(error);

  return (
    !PERMANENT_HTTP_PATTERN.test(message) &&
    !PERMANENT_PREFIX_PATTERN.test(message)
  );
}

export function waitWithAbort(
  delayMs: number,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException(CANCELLED_MESSAGE, "AbortError"));
  }

  if (delayMs <= 0) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException(CANCELLED_MESSAGE, "AbortError"));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

interface TransientRetryOptions {
  readonly maxRetries?: number;
  readonly delayMs?: number;
  readonly signal?: AbortSignal;
  readonly wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly onRetry?: (retry: number) => void;
  readonly retryError?: (error: unknown) => boolean;
}

export async function retryTransientDownload<T>(
  task: () => Promise<T>,
  options: TransientRetryOptions = {},
): Promise<T> {
  const maxRetries = Math.max(0, options.maxRetries ?? 1);
  const delayMs = options.delayMs ?? DEFAULT_TRANSIENT_RETRY_DELAY_MS;
  const wait = options.wait ?? waitWithAbort;

  const runAttempt = async (attempt: number): Promise<T> => {
    if (options.signal?.aborted) {
      throw new DOMException(CANCELLED_MESSAGE, "AbortError");
    }

    try {
      return await task();
    } catch (error) {
      const canRetry =
        attempt < maxRetries &&
        !options.signal?.aborted &&
        (options.retryError ?? isTransientDownloadError)(error);

      if (!canRetry) {
        throw error;
      }

      options.onRetry?.(attempt + 1);
      await wait(delayMs, options.signal);

      return runAttempt(attempt + 1);
    }
  };

  return runAttempt(0);
}
