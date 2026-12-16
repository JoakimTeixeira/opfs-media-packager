type BrowserDownloadChange = chrome.downloads.DownloadDelta;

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
    const downloadState = { settled: false };

    const settleDownload = (finish: () => void): void => {
      if (downloadState.settled) {
        return;
      }

      downloadState.settled = true;
      chrome.downloads.onChanged.removeListener(handleDownloadChange);
      signal?.removeEventListener("abort", cancelDownload);
      finish();
    };

    const cancelDownload = (): void => {
      chrome.downloads.cancel(downloadId).catch(() => {});

      settleDownload(() =>
        reject(new DOMException("Download cancelled", "AbortError")),
      );
    };

    const handleDownloadChange = (delta: BrowserDownloadChange): void => {
      if (delta.id !== downloadId) {
        return;
      }

      const downloadProgressDelta = delta as DownloadByteProgressDelta;

      if (
        downloadProgressDelta.bytesReceived?.current !== undefined ||
        downloadProgressDelta.totalBytes?.current !== undefined
      ) {
        onProgress?.(
          downloadProgressDelta.bytesReceived?.current || 0,
          downloadProgressDelta.totalBytes?.current || 0,
        );
      }

      if (!delta.state) {
        return;
      }

      if (delta.state.current === "in_progress") {
        return;
      }

      if (delta.state.current === "complete") {
        settleDownload(() => resolve(delta));

        return;
      }

      settleDownload(() =>
        reject(new Error("Chrome interrupted the file download.")),
      );
    };

    chrome.downloads.onChanged.addListener(handleDownloadChange);
    signal?.addEventListener("abort", cancelDownload, { once: true });

    if (signal?.aborted) {
      cancelDownload();

      return;
    }

    chrome.downloads.search({ id: downloadId }).then(
      ([existingDownload]) => {
        if (
          existingDownload &&
          (existingDownload.bytesReceived !== undefined ||
            existingDownload.totalBytes !== undefined)
        ) {
          onProgress?.(
            existingDownload.bytesReceived,
            existingDownload.totalBytes,
          );
        }

        if (existingDownload?.state === "complete") {
          settleDownload(() => resolve(existingDownload));
        }

        if (existingDownload?.state === "interrupted") {
          settleDownload(() =>
            reject(new Error("Chrome interrupted the file download.")),
          );
        }
      },
      (error: unknown) => settleDownload(() => reject(error)),
    );
  });
}
