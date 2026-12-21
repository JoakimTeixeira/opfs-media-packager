import type {
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import { isAbortError } from "../download-display.ts";
import { subtitleFilename } from "../lib/shared/filename.ts";

interface TrackVideoSubtitleDependencies {
  readonly appState: {
    trackDownloadCancelled: boolean;
    controller: AbortController | null;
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

export async function downloadMissingTrackVideoSubtitle(
  dependencies: TrackVideoSubtitleDependencies,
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
