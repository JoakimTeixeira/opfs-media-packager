import { waitForBrowserDownload } from "./browser-download-monitor.ts";
import { downloadRelativePath } from "./lib/downloads/download-subfolder.ts";
import { basenameFromString } from "./lib/materials/topic-asset-urls.ts";

interface BrowserDownloadServiceDependencies {
  readonly currentSubfolder: () => string;
  readonly recordDownloadedPath: (relativePath: string) => void;
  readonly updateProgress: (completedBytes: number, totalBytes: number) => void;
  readonly getKeepAliveDepth: () => number;
  readonly setKeepAliveDepth: (depth: number) => void;
}

export function createBrowserDownloadService({
  currentSubfolder,
  recordDownloadedPath,
  updateProgress,
  getKeepAliveDepth,
  setKeepAliveDepth,
}: BrowserDownloadServiceDependencies): {
  readonly save: (
    contents: Blob | Uint8Array | string,
    outputName: string,
    type: string,
    signal?: AbortSignal,
  ) => Promise<string>;
  readonly runRegisteredDownload: (
    downloadUrl: string,
    targetFilename: string,
    signal?: AbortSignal,
  ) => Promise<string>;
  readonly withTabKeepAlive: <T>(task: () => Promise<T>) => Promise<T>;
} {
  const runRegisteredDownload = async (
    downloadUrl: string,
    targetFilename: string,
    signal?: AbortSignal,
  ): Promise<string> => {
    try {
      const message = {
        type: "register-download-target",
        url: downloadUrl,
        filename: targetFilename,
      };

      const registration = await chrome.runtime.sendMessage<
        typeof message,
        { ok?: boolean } | undefined
      >(message);

      if (!registration?.ok) {
        throw new Error(
          "Chrome could not prepare the requested download name.",
        );
      }

      const downloadId = await chrome.downloads.download({
        url: downloadUrl,
        filename: targetFilename,
        saveAs: false,
        conflictAction: "uniquify",
      });

      await waitForBrowserDownload(downloadId, signal, updateProgress);

      const savedItems = await chrome.downloads
        .search({ id: downloadId })
        .catch(() => []);

      return basenameFromString(savedItems[0]?.filename || "");
    } finally {
      chrome.runtime
        .sendMessage({ type: "release-download-target", url: downloadUrl })
        .catch(() => {});
    }
  };

  const save = async (
    contents: Blob | Uint8Array | string,
    outputName: string,
    type: string,
    signal?: AbortSignal,
  ): Promise<string> => {
    const targetFilename = downloadRelativePath(currentSubfolder(), outputName);

    const blob =
      contents instanceof Blob
        ? contents
        : new Blob([contents as BlobPart], { type });

    const objectUrl = URL.createObjectURL(blob);

    try {
      const actualBasename = await runRegisteredDownload(
        objectUrl,
        targetFilename,
        signal,
      );

      const savedOutputName = actualBasename || outputName;

      recordDownloadedPath(
        actualBasename
          ? downloadRelativePath(currentSubfolder(), savedOutputName)
          : targetFilename,
      );

      return savedOutputName;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const withTabKeepAlive = async <T>(task: () => Promise<T>): Promise<T> => {
    const nextDepth = getKeepAliveDepth() + 1;

    setKeepAliveDepth(nextDepth);

    if (nextDepth === 1) {
      await setDownloadTabKeepAlive(true);
    }

    try {
      return await task();
    } finally {
      const remainingDepth = Math.max(0, getKeepAliveDepth() - 1);

      setKeepAliveDepth(remainingDepth);

      if (remainingDepth === 0) {
        await setDownloadTabKeepAlive(false);
      }
    }
  };

  return { save, runRegisteredDownload, withTabKeepAlive };
}

function setDownloadTabKeepAlive(keepAlive: boolean): Promise<void> {
  return chrome.runtime
    .sendMessage({ type: "set-download-tab-keepalive", keepAlive })
    .then(() => undefined)
    .catch(() => undefined);
}
