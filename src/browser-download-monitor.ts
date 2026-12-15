import type { ThrownValue } from "./lib/security/external-values.ts";

interface DownloadByteProgressDelta {
  readonly id: number;
  readonly bytesReceived?: {
    readonly current?: number;
  };
  readonly totalBytes?: {
    readonly current?: number;
  };
}

export function waitForBrowserDownload(
  downloadId: number,
  signal?: AbortSignal,
  onProgress?: (bytesReceived: number, totalBytes: number) => void,
): Promise<chrome.downloads.DownloadItem | chrome.downloads.DownloadDelta> {
  return new Promise((resolve, reject) => {
    const state = { settled: false };

    const settle = (finish: () => void): void => {
      if (state.settled) {
        return;
      }

      state.settled = true;
      chrome.downloads.onChanged.removeListener(listener);
      signal?.removeEventListener("abort", onAbort);
      finish();
    };

    const onAbort = (): void => {
      chrome.downloads.cancel(downloadId).catch(() => {});

      settle(() =>
        reject(new DOMException("Download cancelled", "AbortError")),
      );
    };

    const listener = (delta: chrome.downloads.DownloadDelta): void => {
      if (delta.id !== downloadId) {
        return;
      }

      const progressDelta = delta as DownloadByteProgressDelta;

      if (
        progressDelta.bytesReceived?.current !== undefined ||
        progressDelta.totalBytes?.current !== undefined
      ) {
        onProgress?.(
          progressDelta.bytesReceived?.current || 0,
          progressDelta.totalBytes?.current || 0,
        );
      }

      if (!delta.state) {
        return;
      }

      if (delta.state.current === "in_progress") {
        return;
      }

      if (delta.state.current === "complete") {
        settle(() => resolve(delta));

        return;
      }

      settle(() => reject(new Error("Chrome interrupted the file download.")));
    };

    chrome.downloads.onChanged.addListener(listener);
    signal?.addEventListener("abort", onAbort, { once: true });

    if (signal?.aborted) {
      onAbort();

      return;
    }

    chrome.downloads.search({ id: downloadId }).then(
      ([existing]) => {
        if (
          existing &&
          (existing.bytesReceived !== undefined ||
            existing.totalBytes !== undefined)
        ) {
          onProgress?.(existing.bytesReceived, existing.totalBytes);
        }

        if (existing?.state === "complete") {
          settle(() => resolve(existing));
        }

        if (existing?.state === "interrupted") {
          settle(() =>
            reject(new Error("Chrome interrupted the file download.")),
          );
        }
      },
      (error: ThrownValue) => settle(() => reject(error)),
    );
  });
}
