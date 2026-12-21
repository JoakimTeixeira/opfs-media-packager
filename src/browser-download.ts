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
    mediaType: string,
    signal?: AbortSignal,
  ) => Promise<string>;
  readonly runRegisteredDownload: (
    downloadUrl: string,
    targetFilename: string,
    signal?: AbortSignal,
  ) => Promise<string>;
  readonly monitorDownload: (
    downloadId: number,
    signal?: AbortSignal,
  ) => Promise<void>;
  readonly withTabKeepAlive: <T>(task: () => Promise<T>) => Promise<T>;
} {
  const runRegisteredDownload = async (
    downloadUrl: string,
    targetFilename: string,
    signal?: AbortSignal,
  ): Promise<string> => {
    try {
      const registrationMessage = {
        type: "register-download-target",
        url: downloadUrl,
        filename: targetFilename,
      };

      const registrationResult = await chrome.runtime.sendMessage<
        typeof registrationMessage,
        { ok?: boolean } | undefined
      >(registrationMessage);

      if (!registrationResult?.ok) {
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

      const savedDownloads = await chrome.downloads
        .search({ id: downloadId })
        .catch(() => []);

      return basenameFromString(savedDownloads[0]?.filename || "");
    } finally {
      chrome.runtime
        .sendMessage({ type: "release-download-target", url: downloadUrl })
        .catch(() => {});
    }
  };

  const save = async (
    contents: Blob | Uint8Array | string,
    outputName: string,
    mediaType: string,
    signal?: AbortSignal,
  ): Promise<string> => {
    const targetFilename = downloadRelativePath(currentSubfolder(), outputName);

    const blob =
      contents instanceof Blob
        ? contents
        : new Blob([contents as BlobPart], { type: mediaType });

    const objectUrl = URL.createObjectURL(blob);

    try {
      const savedBasename = await runRegisteredDownload(
        objectUrl,
        targetFilename,
        signal,
      );

      const savedOutputName = savedBasename || outputName;

      recordDownloadedPath(
        savedBasename
          ? downloadRelativePath(currentSubfolder(), savedOutputName)
          : targetFilename,
      );

      return savedOutputName;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const withTabKeepAlive = async <T>(task: () => Promise<T>): Promise<T> => {
    const nextKeepAliveDepth = getKeepAliveDepth() + 1;

    setKeepAliveDepth(nextKeepAliveDepth);

    if (nextKeepAliveDepth === 1) {
      await setDownloadTabKeepAlive(true);
    }

    try {
      return await task();
    } finally {
      const remainingKeepAliveDepth = Math.max(0, getKeepAliveDepth() - 1);

      setKeepAliveDepth(remainingKeepAliveDepth);

      if (remainingKeepAliveDepth === 0) {
        await setDownloadTabKeepAlive(false);
      }
    }
  };

  const monitorDownload = async (
    downloadId: number,
    signal?: AbortSignal,
  ): Promise<void> => {
    await waitForBrowserDownload(downloadId, signal, updateProgress);
  };

  return { save, runRegisteredDownload, monitorDownload, withTabKeepAlive };
}

function setDownloadTabKeepAlive(keepAlive: boolean): Promise<void> {
  return chrome.runtime
    .sendMessage({ type: "set-download-tab-keepalive", keepAlive })
    .then(() => undefined)
    .catch(() => undefined);
}
