import type {
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import { isAbortError } from "../download-display.ts";
import {
  isRetryableAssetError,
  MAX_ASSET_DOWNLOAD_RETRIES,
  retryTransientDownload,
} from "../lib/downloads/transient-retry.ts";
import { subtitleFilename } from "../lib/shared/filename.ts";

export type SubtitleDownloadStatus = "saved" | "skipped" | "failed" | "none";

interface TrackVideoSubtitleDependencies {
  readonly appState: {
    trackDownloadCancelled: boolean;
    controller: AbortController | null;
  };
  readonly retryDelayMs?: number;
  readonly onSubtitleRetry?: (retry: number) => void;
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
  readonly setBusy: (busy: boolean, downloadActive?: boolean) => void;
  readonly withDownloadTabKeepAlive: <T>(
    operation: () => Promise<T>,
  ) => Promise<T>;
}

export async function downloadDirectSubtitleSidecar(
  dependencies: TrackVideoSubtitleDependencies,
  track: KnownSubtitleTrack | null,
  savedFilename: string,
  signal: AbortSignal,
): Promise<SubtitleDownloadStatus> {
  const {
    appState,
    retryDelayMs,
    isAlreadyDownloadedFile,
    subtitleText,
    saveBrowserDownload,
  } = dependencies;

  if (!track?.url) {
    return "none";
  }

  const subtitleName = subtitleFilename(savedFilename, track.url);

  if (isAlreadyDownloadedFile(subtitleName)) {
    return "skipped";
  }

  try {
    await retryTransientDownload(
      async () => {
        const text = await subtitleText(track, signal);

        await saveBrowserDownload(text, subtitleName, "text/vtt;charset=utf-8");
      },
      {
        maxRetries: MAX_ASSET_DOWNLOAD_RETRIES,
        retryError: isRetryableAssetError,
        delayMs: retryDelayMs,
        signal,
        onRetry: dependencies.onSubtitleRetry,
      },
    );

    return "saved";
  } catch (subtitleError) {
    if (appState.trackDownloadCancelled || isAbortError(subtitleError)) {
      throw subtitleError;
    }

    console.info("OPFS Media Packager subtitle download", subtitleError);

    return "failed";
  }
}

export async function downloadMissingTrackVideoSubtitle(
  dependencies: TrackVideoSubtitleDependencies,
  videoEntry: TrackTopicDownload,
  trackDownload: TrackDownloadPlan,
  savedFilename: string,
): Promise<{
  readonly outcome: "completed" | "cancelled";
  readonly subtitleStatus: SubtitleDownloadStatus;
}> {
  const {
    appState,
    retryDelayMs,
    isAlreadyDownloadedFile,
    subtitleText,
    saveBrowserDownload,
    withDownloadTabKeepAlive,
    setBusy,
  } = dependencies;

  if (trackDownload.subtitleDownloadPreference === "none") {
    return { outcome: "completed", subtitleStatus: "none" };
  }

  const track = videoEntry.subtitles?.[0];

  if (!track?.url) {
    return { outcome: "completed", subtitleStatus: "none" };
  }

  const subtitleName = subtitleFilename(savedFilename, track.url);

  if (isAlreadyDownloadedFile(subtitleName)) {
    return { outcome: "completed", subtitleStatus: "skipped" };
  }

  const controller = new AbortController();

  appState.controller = controller;
  setBusy(true, true);

  return withDownloadTabKeepAlive(async () => {
    try {
      await retryTransientDownload(
        async () => {
          const contents = await subtitleText(track, controller.signal);

          if (appState.trackDownloadCancelled || controller.signal.aborted) {
            throw new DOMException("Download cancelled", "AbortError");
          }

          await saveBrowserDownload(
            contents,
            subtitleName,
            "text/vtt;charset=utf-8",
          );
        },
        {
          maxRetries: MAX_ASSET_DOWNLOAD_RETRIES,
          retryError: isRetryableAssetError,
          delayMs: retryDelayMs,
          signal: controller.signal,
          onRetry: dependencies.onSubtitleRetry,
        },
      );

      return { outcome: "completed", subtitleStatus: "saved" };
    } catch (error) {
      if (appState.trackDownloadCancelled || isAbortError(error)) {
        return { outcome: "cancelled", subtitleStatus: "none" };
      }

      console.info("OPFS Media Packager subtitle download", error);

      return { outcome: "completed", subtitleStatus: "failed" };
    } finally {
      appState.controller = null;
      setBusy(false);
    }
  });
}
