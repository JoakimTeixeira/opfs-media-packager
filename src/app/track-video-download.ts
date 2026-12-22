import type {
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import { directVideoFilename } from "./track-download-rules.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import { isAbortError } from "../download-display.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { downloadRelativePath } from "../lib/downloads/download-subfolder.ts";
import { mediaFilename } from "../lib/shared/filename.ts";
import { outputFormatOrDefault } from "../lib/downloads/download-preferences.ts";
import {
  waitForActiveVideoDownload,
  waitForActiveVideoWithController,
  type FindInProgressDownloadFn,
  type MonitorBrowserDownloadFn,
} from "./in-progress-video-monitor.ts";
import {
  downloadDirectSubtitleSidecar,
  downloadMissingTrackVideoSubtitle,
  type SubtitleDownloadStatus,
} from "./track-video-subtitles.ts";

interface TrackVideoAttemptResult {
  readonly outcome: "completed" | "cancelled";
  readonly savedFilename: string;
  readonly skipped: boolean;
  readonly subtitleStatus?: SubtitleDownloadStatus;
}

interface TrackVideoAppState {
  trackDownloadCancelled: boolean;
  trackFolderSegments: readonly string[];
  sourceTabId: number | null;
  sourcePageUrl: string;
  controller: AbortController | null;
}

interface TrackVideoDownloadDependencies {
  readonly appState: TrackVideoAppState;
  readonly elements: {
    readonly videoTitle: HTMLElement;
    readonly sourceHost: HTMLElement;
    readonly filename: HTMLInputElement;
    readonly manifestUrl: HTMLInputElement;
    readonly subtitleNote: HTMLElement;
    readonly progress: HTMLProgressElement;
    readonly container: HTMLSelectElement;
  };
  readonly retryDelayMs?: number;
  readonly onSubtitleRetry?: (retry: number) => void;
  readonly isAlreadyDownloadedFile: (filename: string) => boolean;
  readonly findInProgressDownload?: FindInProgressDownloadFn;
  readonly monitorBrowserDownload?: MonitorBrowserDownloadFn;
  readonly subtitleText: (
    track: KnownSubtitleTrack,
    signal: AbortSignal,
  ) => Promise<string>;
  readonly saveBrowserDownload: (
    contents: Uint8Array | string,
    filename: string,
    mimeType: string,
  ) => Promise<string>;
  readonly currentDownloadSubfolder: () => string;
  readonly runRegisteredBrowserDownload: (
    url: string,
    targetFilename: string,
    signal: AbortSignal,
  ) => Promise<string>;
  readonly recordDownloadedRelativePath: (relativePath: string) => void;
  readonly setBusy: (busy: boolean, downloadActive?: boolean) => void;
  readonly withDownloadTabKeepAlive: <T>(
    operation: () => Promise<T>,
  ) => Promise<T>;
  readonly setStatus: (title: string, details?: string) => void;
  readonly prepareTrackTopic: (
    topic: TrackTopicDownload,
    plan: TrackDownloadPlan,
  ) => Promise<void>;
  readonly startDownload: () => Promise<"completed" | "cancelled">;
}

const cancelledVideo = (savedFilename: string) =>
  Object.freeze({
    outcome: "cancelled" as const,
    savedFilename,
    skipped: false,
  });

async function settleExistingHlsVideo(
  dependencies: TrackVideoDownloadDependencies,
  videoEntry: TrackTopicDownload,
  trackDownload: TrackDownloadPlan,
  plannedFilename: string,
  plannedOutputFormat: ReturnType<typeof outputFormatOrDefault>,
) {
  const { appState, currentDownloadSubfolder, setStatus } = dependencies;

  setStatus(
    "Skipping existing video…",
    `${plannedFilename} already exists in Downloads / ${currentDownloadSubfolder()}.`,
  );

  const subResult =
    plannedOutputFormat === "mp4"
      ? await downloadMissingTrackVideoSubtitle(
          dependencies,
          videoEntry,
          trackDownload,
          plannedFilename,
        )
      : { outcome: "completed" as const, subtitleStatus: "none" as const };

  if (subResult.outcome === "cancelled" || appState.trackDownloadCancelled) {
    return cancelledVideo(plannedFilename);
  }

  return Object.freeze({
    outcome: "completed" as const,
    savedFilename: plannedFilename,
    skipped: subResult.subtitleStatus !== "saved",
    subtitleStatus: subResult.subtitleStatus,
  });
}

async function runHlsTrackVideoEntry(
  dependencies: TrackVideoDownloadDependencies,
  videoEntry: TrackTopicDownload,
  trackDownload: TrackDownloadPlan,
): Promise<TrackVideoAttemptResult> {
  const {
    appState,
    elements: { filename, container },
    isAlreadyDownloadedFile,
    findInProgressDownload,
    monitorBrowserDownload,
    currentDownloadSubfolder,
    recordDownloadedRelativePath,
    setBusy,
    withDownloadTabKeepAlive,
    setStatus,
    prepareTrackTopic,
    startDownload,
  } = dependencies;

  appState.trackFolderSegments = videoEntry.folderPath || [];
  appState.sourceTabId = trackDownload.sourceTabId ?? null;
  appState.sourcePageUrl = videoEntry.sourceUrl || "";

  const plannedOutputFormat = outputFormatOrDefault(
    trackDownload.outputFormat || container.value,
  );

  const plannedFilename = mediaFilename(
    videoEntry.title || "video",
    plannedOutputFormat,
  );

  const activeState = await waitForActiveVideoWithController({
    appState,
    outputFilename: plannedFilename,
    targetFilename: downloadRelativePath(
      currentDownloadSubfolder(),
      plannedFilename,
    ),
    findInProgressDownload,
    monitorBrowserDownload,
    setStatus,
    recordDownloadedRelativePath,
    setBusy,
    withDownloadTabKeepAlive,
  });

  if (activeState !== "none") {
    return settleActiveHlsVideo(
      dependencies,
      videoEntry,
      trackDownload,
      plannedFilename,
      plannedOutputFormat,
      activeState,
    );
  }

  if (isAlreadyDownloadedFile(plannedFilename)) {
    return settleExistingHlsVideo(
      dependencies,
      videoEntry,
      trackDownload,
      plannedFilename,
      plannedOutputFormat,
    );
  }

  await prepareTrackTopic(videoEntry, trackDownload);

  const savedFilename = mediaFilename(
    filename.value,
    outputFormatOrDefault(container.value),
  );

  const outcome = await startDownload();

  return Object.freeze({ outcome, savedFilename, skipped: false });
}

async function settleActiveHlsVideo(
  dependencies: TrackVideoDownloadDependencies,
  videoEntry: TrackTopicDownload,
  trackDownload: TrackDownloadPlan,
  plannedFilename: string,
  plannedOutputFormat: ReturnType<typeof outputFormatOrDefault>,
  activeState: "completed" | "cancelled",
) {
  if (
    activeState === "cancelled" ||
    dependencies.appState.trackDownloadCancelled
  ) {
    return cancelledVideo(plannedFilename);
  }

  const subResult =
    plannedOutputFormat === "mp4"
      ? await downloadMissingTrackVideoSubtitle(
          dependencies,
          videoEntry,
          trackDownload,
          plannedFilename,
        )
      : null;

  return Object.freeze({
    outcome: "completed" as const,
    savedFilename: plannedFilename,
    skipped: false,
    subtitleStatus: subResult?.subtitleStatus ?? ("none" as const),
  });
}

export function createTrackVideoDownloader(
  dependencies: TrackVideoDownloadDependencies,
) {
  const {
    appState,
    elements: {
      videoTitle,
      sourceHost,
      filename,
      manifestUrl,
      subtitleNote,
      progress,
    },
    isAlreadyDownloadedFile,
    findInProgressDownload,
    monitorBrowserDownload,
    currentDownloadSubfolder,
    runRegisteredBrowserDownload,
    recordDownloadedRelativePath,
    setBusy,
    withDownloadTabKeepAlive,
    setStatus,
  } = dependencies;

  async function downloadDirectTrackVideo(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    onSubtitleRetry?: (retry: number) => void,
  ): Promise<TrackVideoAttemptResult> {
    const safeUrl = safeMediaUrl(item.url || "");

    if (!safeUrl) {
      throw new Error("Unsafe direct video URL.");
    }

    const topicTitle = item.title || "video";
    const savedFilename = directVideoFilename(topicTitle, safeUrl);

    appState.trackFolderSegments = item.folderPath || [];
    appState.sourceTabId = trackDownload.sourceTabId ?? null;
    appState.sourcePageUrl = item.sourceUrl || "";

    const targetFilename = downloadRelativePath(
      currentDownloadSubfolder(),
      savedFilename,
    );

    const track =
      trackDownload.subtitleDownloadPreference === "none"
        ? null
        : item.subtitles?.[0] || null;

    if (!trackDownload.title) {
      videoTitle.textContent = topicTitle;
      sourceHost.textContent = "Direct video";
    }

    filename.value = savedFilename;
    manifestUrl.value = safeUrl;
    subtitleNote.hidden = !track;

    subtitleNote.textContent = track
      ? `${track.language || "Subtitle"} is saved as a matching VTT file.`
      : "";

    const controller = new AbortController();

    appState.controller = controller;
    setBusy(true, true);

    return withDownloadTabKeepAlive(async () => {
      try {
        progress.max = 1;
        progress.value = 0;

        const activeState = await waitForActiveVideoDownload({
          outputFilename: savedFilename,
          targetFilename,
          signal: controller.signal,
          isCancelled: () => appState.trackDownloadCancelled,
          findInProgressDownload,
          monitorBrowserDownload,
          setStatus,
          recordDownloadedRelativePath,
        });

        if (activeState === "cancelled") {
          return cancelledVideo(savedFilename);
        }

        const videoExistsOnDisk =
          activeState === "none" && isAlreadyDownloadedFile(savedFilename);

        if (activeState === "none" && !videoExistsOnDisk) {
          setStatus("Downloading video…", savedFilename);

          await runRegisteredBrowserDownload(
            safeUrl,
            targetFilename,
            controller.signal,
          );

          recordDownloadedRelativePath(targetFilename);
        }

        if (appState.trackDownloadCancelled || controller.signal.aborted) {
          return cancelledVideo(savedFilename);
        }

        const subtitleStatus = await downloadDirectSubtitleSidecar(
          { ...dependencies, onSubtitleRetry },
          track,
          savedFilename,
          controller.signal,
        );

        progress.value = 1;

        setStatus(
          videoExistsOnDisk
            ? "Skipped existing video"
            : "Direct video finished",
          videoExistsOnDisk
            ? `${savedFilename} already exists in Downloads / ${currentDownloadSubfolder()}.`
            : `${savedFilename} saved to Downloads / ${currentDownloadSubfolder()}.`,
        );

        return Object.freeze({
          outcome: "completed" as const,
          savedFilename,
          skipped: videoExistsOnDisk && subtitleStatus !== "saved",
          subtitleStatus,
        });
      } catch (error) {
        if (appState.trackDownloadCancelled || isAbortError(error)) {
          setStatus("Download cancelled", "The video download was cancelled.");

          return cancelledVideo(savedFilename);
        }

        throw error;
      } finally {
        appState.controller = null;
        setBusy(false);
      }
    });
  }

  const runHlsTrackVideo = (
    videoEntry: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    onSubtitleRetry?: (retry: number) => void,
  ) =>
    runHlsTrackVideoEntry(
      { ...dependencies, onSubtitleRetry },
      videoEntry,
      trackDownload,
    );

  return Object.freeze({ downloadDirectTrackVideo, runHlsTrackVideo });
}
