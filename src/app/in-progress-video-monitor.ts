import { isAbortError } from "../download-display.ts";

export type FindInProgressDownloadFn = (
  outputName: string,
  folder?: string,
) => Promise<{ readonly id: number; readonly filename: string } | null>;

export type MonitorBrowserDownloadFn = (
  downloadId: number,
  signal?: AbortSignal,
) => Promise<void>;

interface ActiveVideoMonitorOptions {
  readonly outputFilename: string;
  readonly targetFilename: string;
  readonly signal: AbortSignal;
  readonly isCancelled: () => boolean;
  readonly findInProgressDownload?: FindInProgressDownloadFn;
  readonly monitorBrowserDownload?: MonitorBrowserDownloadFn;
  readonly setStatus: (title: string, details?: string) => void;
  readonly recordDownloadedRelativePath: (relativePath: string) => void;
}

/**
 * When Chrome is already downloading the target video file in the background,
 * monitor it to completion instead of skipping it or starting a duplicate.
 */
export async function waitForActiveVideoDownload({
  outputFilename,
  targetFilename,
  signal,
  isCancelled,
  findInProgressDownload,
  monitorBrowserDownload,
  setStatus,
  recordDownloadedRelativePath,
}: ActiveVideoMonitorOptions): Promise<"none" | "completed" | "cancelled"> {
  if (!findInProgressDownload || !monitorBrowserDownload) {
    return "none";
  }

  const inProgress = await findInProgressDownload(outputFilename);

  if (!inProgress) {
    return "none";
  }

  setStatus(
    "Downloading video…",
    `${outputFilename} is downloading in Chrome…`,
  );

  try {
    await monitorBrowserDownload(inProgress.id, signal);
    recordDownloadedRelativePath(targetFilename);

    return "completed";
  } catch (error) {
    if (isCancelled() || isAbortError(error)) {
      return "cancelled";
    }

    return "none";
  }
}

export async function waitForActiveVideoWithController(options: {
  readonly appState: {
    controller: AbortController | null;
    trackDownloadCancelled: boolean;
  };
  readonly outputFilename: string;
  readonly targetFilename: string;
  readonly findInProgressDownload?: FindInProgressDownloadFn;
  readonly monitorBrowserDownload?: MonitorBrowserDownloadFn;
  readonly setStatus: ActiveVideoMonitorOptions["setStatus"];
  readonly recordDownloadedRelativePath: ActiveVideoMonitorOptions["recordDownloadedRelativePath"];
  readonly setBusy: (busy: boolean, downloadActive?: boolean) => void;
  readonly withDownloadTabKeepAlive: <T>(
    operation: () => Promise<T>,
  ) => Promise<T>;
}): Promise<"none" | "completed" | "cancelled"> {
  if (!options.findInProgressDownload || !options.monitorBrowserDownload) {
    return "none";
  }

  const controller = new AbortController();

  options.appState.controller = controller;
  options.setBusy(true, true);

  return options.withDownloadTabKeepAlive(async () => {
    try {
      return await waitForActiveVideoDownload({
        outputFilename: options.outputFilename,
        targetFilename: options.targetFilename,
        signal: controller.signal,
        isCancelled: () => options.appState.trackDownloadCancelled,
        findInProgressDownload: options.findInProgressDownload,
        monitorBrowserDownload: options.monitorBrowserDownload,
        setStatus: options.setStatus,
        recordDownloadedRelativePath: options.recordDownloadedRelativePath,
      });
    } finally {
      options.appState.controller = null;
      options.setBusy(false);
    }
  });
}
