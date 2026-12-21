import type {
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import { directVideoFilename } from "./track-download-rules.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import { isAbortError } from "../download-display.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { downloadRelativePath } from "../lib/downloads/download-subfolder.ts";
import { mediaFilename, subtitleFilename } from "../lib/shared/filename.ts";
import { outputFormatOrDefault } from "../lib/downloads/download-preferences.ts";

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
  readonly isAlreadyDownloadedFile: (filename: string) => boolean;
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

async function downloadDirectSubtitleSidecar(
  dependencies: TrackVideoDownloadDependencies,
  track: KnownSubtitleTrack | null,
  savedFilename: string,
  signal: AbortSignal,
): Promise<boolean> {
  const {
    appState,
    isAlreadyDownloadedFile,
    subtitleText,
    saveBrowserDownload,
  } = dependencies;

  if (!track?.url) {
    return false;
  }

  const subtitleName = subtitleFilename(savedFilename, track.url);

  if (isAlreadyDownloadedFile(subtitleName)) {
    return false;
  }

  try {
    const text = await subtitleText(track, signal);

    await saveBrowserDownload(text, subtitleName, "text/vtt;charset=utf-8");

    return true;
  } catch (subtitleError) {
    if (appState.trackDownloadCancelled || isAbortError(subtitleError)) {
      throw subtitleError;
    }

    console.info("OPFS Media Packager subtitle download", subtitleError);

    return false;
  }
}

async function downloadMissingTrackVideoSubtitle(
  dependencies: TrackVideoDownloadDependencies,
  videoEntry: TrackTopicDownload,
  trackDownload: TrackDownloadPlan,
  savedFilename: string,
): Promise<{
  readonly outcome: "completed" | "cancelled";
  readonly saved: boolean;
}> {
  const {
    appState,
    isAlreadyDownloadedFile,
    subtitleText,
    saveBrowserDownload,
    withDownloadTabKeepAlive,
    setBusy,
  } = dependencies;

  if (trackDownload.subtitleDownloadPreference === "none") {
    return { outcome: "completed", saved: false };
  }

  const track = videoEntry.subtitles?.[0];

  if (!track?.url) {
    return { outcome: "completed", saved: false };
  }

  const subtitleName = subtitleFilename(savedFilename, track.url);

  if (isAlreadyDownloadedFile(subtitleName)) {
    return { outcome: "completed", saved: false };
  }

  const controller = new AbortController();

  appState.controller = controller;
  setBusy(true, true);

  return withDownloadTabKeepAlive(async () => {
    try {
      const contents = await subtitleText(track, controller.signal);

      if (appState.trackDownloadCancelled || controller.signal.aborted) {
        return { outcome: "cancelled", saved: false };
      }

      await saveBrowserDownload(
        contents,
        subtitleName,
        "text/vtt;charset=utf-8",
      );

      return { outcome: "completed", saved: true };
    } catch (error) {
      if (appState.trackDownloadCancelled || isAbortError(error)) {
        return { outcome: "cancelled", saved: false };
      }

      console.info("OPFS Media Packager subtitle download", error);

      return { outcome: "completed", saved: false };
    } finally {
      appState.controller = null;
      setBusy(false);
    }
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
      container,
    },
    isAlreadyDownloadedFile,
    currentDownloadSubfolder,
    runRegisteredBrowserDownload,
    recordDownloadedRelativePath,
    setBusy,
    withDownloadTabKeepAlive,
    setStatus,
    prepareTrackTopic,
    startDownload,
  } = dependencies;

  async function downloadDirectTrackVideo(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
  ): Promise<{
    readonly outcome: "completed" | "cancelled";
    readonly savedFilename: string;
    readonly skipped: boolean;
  }> {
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

    const videoExistsOnDisk = isAlreadyDownloadedFile(savedFilename);
    const controller = new AbortController();

    appState.controller = controller;
    setBusy(true, true);

    return withDownloadTabKeepAlive(async () => {
      try {
        progress.max = 1;
        progress.value = 0;

        if (!videoExistsOnDisk) {
          setStatus("Downloading video…", savedFilename);

          await runRegisteredBrowserDownload(
            safeUrl,
            targetFilename,
            controller.signal,
          );

          recordDownloadedRelativePath(targetFilename);
        }

        if (appState.trackDownloadCancelled || controller.signal.aborted) {
          return Object.freeze({
            outcome: "cancelled" as const,
            savedFilename,
            skipped: false,
          });
        }

        const savedSub = await downloadDirectSubtitleSidecar(
          dependencies,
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
          skipped: videoExistsOnDisk && !savedSub,
        });
      } catch (error) {
        if (appState.trackDownloadCancelled || isAbortError(error)) {
          setStatus("Download cancelled", "The video download was cancelled.");

          return Object.freeze({
            outcome: "cancelled" as const,
            savedFilename,
            skipped: false,
          });
        }

        throw error;
      } finally {
        appState.controller = null;
        setBusy(false);
      }
    });
  }

  async function runHlsTrackVideo(
    videoEntry: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
  ): Promise<{
    readonly outcome: "completed" | "cancelled";
    readonly savedFilename: string;
    readonly skipped: boolean;
  }> {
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

    if (isAlreadyDownloadedFile(plannedFilename)) {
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
          : { outcome: "completed" as const, saved: false };

      if (
        subResult.outcome === "cancelled" ||
        appState.trackDownloadCancelled
      ) {
        return Object.freeze({
          outcome: "cancelled" as const,
          savedFilename: plannedFilename,
          skipped: false,
        });
      }

      return Object.freeze({
        outcome: "completed" as const,
        savedFilename: plannedFilename,
        skipped: !subResult.saved,
      });
    }

    await prepareTrackTopic(videoEntry, trackDownload);

    const savedFilename = mediaFilename(
      filename.value,
      outputFormatOrDefault(container.value),
    );

    const outcome = await startDownload();

    return Object.freeze({ outcome, savedFilename, skipped: false });
  }

  return Object.freeze({ downloadDirectTrackVideo, runHlsTrackVideo });
}
