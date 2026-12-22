import type {
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import { subtitleFilename, videoFilename } from "../lib/shared/filename.ts";
import { isAbortError } from "../download-display.ts";
import { retryTransientDownload } from "../lib/downloads/transient-retry.ts";
import type { NonvideoTopicSubtitleDependencies } from "./nonvideo-topic-download-types.ts";

export function createNonvideoTopicSubtitleService({
  appState,
  setTrackResourceProgress,
  setBusy,
  withDownloadTabKeepAlive,
  setStatus,
  currentDownloadSubfolder,
  isAlreadyDownloadedFile,
  subtitleText,
  saveBrowserDownload,
}: NonvideoTopicSubtitleDependencies) {
  async function downloadStandaloneTrackSubtitle(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
  ): Promise<{
    readonly outcome: "completed" | "cancelled";
    readonly saved: boolean;
  }> {
    if (trackDownload.subtitleDownloadPreference === "none") {
      return { outcome: "completed", saved: false };
    }

    const track = item.subtitles?.[0];

    if (!track?.url) {
      return { outcome: "completed", saved: false };
    }

    const topicTitle = item.title || "video";
    const targetName = subtitleFilename(videoFilename(topicTitle), track.url);

    if (isAlreadyDownloadedFile(targetName)) {
      return { outcome: "completed", saved: false };
    }

    const controller = new AbortController();

    appState.controller = controller;
    setBusy(true, true);

    return withDownloadTabKeepAlive(async () => {
      try {
        setStatus(
          "Downloading subtitle…",
          `${topicTitle} (${track.language || "Subtitle"})`,
        );

        await retryTransientDownload(
          async () => {
            const text = await subtitleText(track, controller.signal);

            if (appState.trackDownloadCancelled || controller.signal.aborted) {
              throw new DOMException("Download cancelled", "AbortError");
            }

            await saveBrowserDownload(
              text,
              targetName,
              "text/vtt;charset=utf-8",
            );
          },
          { maxRetries: 1, signal: controller.signal },
        );

        setStatus(
          "Subtitle finished",
          `${targetName} saved to Downloads / ${currentDownloadSubfolder()}.`,
        );

        return { outcome: "completed", saved: true };
      } catch (error) {
        if (appState.trackDownloadCancelled || isAbortError(error)) {
          setStatus(
            "Download cancelled",
            "Remaining track topics were skipped.",
          );

          return { outcome: "cancelled", saved: false };
        }

        throw error;
      } finally {
        appState.controller = null;
        setBusy(false);
      }
    });
  }

  async function downloadTrackSubtitleResource(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    resourceId: string | null,
  ): Promise<Awaited<ReturnType<typeof downloadStandaloneTrackSubtitle>>> {
    appState.currentTrackResourceId = resourceId;
    setTrackResourceProgress(resourceId, "downloading", 0);

    try {
      return await downloadStandaloneTrackSubtitle(item, trackDownload);
    } catch (error) {
      setTrackResourceProgress(
        resourceId,
        isAbortError(error) ? "pending" : "failed",
        0,
      );

      throw error;
    } finally {
      appState.currentTrackResourceId = null;
    }
  }

  return Object.freeze({
    downloadStandaloneTrackSubtitle,
    downloadTrackSubtitleResource,
  });
}
