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

const DOWNLOAD_PROGRESS_POLL_INTERVAL_MS = 1500;

export function waitForBrowserDownload(
  downloadId: number,
  signal?: AbortSignal,
  onProgress?: (bytesReceived: number, totalBytes: number) => void,
): Promise<chrome.downloads.DownloadItem | chrome.downloads.DownloadDelta> {
  return new Promise((resolve, reject) => {
    const downloadState: {
      settled: boolean;
      polling: boolean;
      lastTotalBytes: number;
      pollTimer: ReturnType<typeof setInterval> | null;
    } = {
      settled: false,
      polling: false,
      lastTotalBytes: 0,
      pollTimer: null,
    };

    const settleDownload = (finish: () => void): void => {
      if (downloadState.settled) {
        return;
      }

      downloadState.settled = true;

      if (downloadState.pollTimer !== null) {
        clearInterval(downloadState.pollTimer);
        downloadState.pollTimer = null;
      }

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

    const reportBytes = (
      bytesReceived: number | undefined,
      totalBytes: number | undefined,
    ): void => {
      if (typeof totalBytes === "number" && totalBytes > 0) {
        downloadState.lastTotalBytes = totalBytes;
      }

      onProgress?.(
        bytesReceived || 0,
        totalBytes || downloadState.lastTotalBytes,
      );
    };

    async function inspectDownloadSnapshot(
      rejectOnLookupError: boolean,
    ): Promise<void> {
      if (downloadState.settled || downloadState.polling) {
        return;
      }

      downloadState.polling = true;

      try {
        const [existingDownload] = await chrome.downloads.search({
          id: downloadId,
        });

        if (downloadState.settled) {
          return;
        }

        if (
          existingDownload &&
          (existingDownload.bytesReceived !== undefined ||
            existingDownload.totalBytes !== undefined)
        ) {
          reportBytes(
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
      } catch (error: unknown) {
        if (rejectOnLookupError) {
          settleDownload(() => reject(error));
        }
      } finally {
        downloadState.polling = false;
      }
    }

    const handleDownloadChange = (delta: BrowserDownloadChange): void => {
      if (delta.id !== downloadId) {
        return;
      }

      const downloadProgressDelta = delta as DownloadByteProgressDelta;

      if (
        downloadProgressDelta.bytesReceived?.current !== undefined ||
        downloadProgressDelta.totalBytes?.current !== undefined
      ) {
        reportBytes(
          downloadProgressDelta.bytesReceived?.current,
          downloadProgressDelta.totalBytes?.current,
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

    inspectDownloadSnapshot(true).catch(() => {});

    downloadState.pollTimer = setInterval(() => {
      inspectDownloadSnapshot(false).catch(() => {});
    }, DOWNLOAD_PROGRESS_POLL_INTERVAL_MS);
  });
}
