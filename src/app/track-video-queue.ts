import type {
  SavedTopicVideoArtifact,
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import {
  isDirectTrackVideo,
  topicVideoEntries,
} from "./track-download-rules.ts";
import type { TrackResourceStatus } from "../lib/downloads/track-resources.ts";
import type { createTrackVideoDownloader } from "./track-video-download.ts";
import { isAbortError } from "../download-display.ts";
import {
  applyRefreshedPrimaryVideoToPlan,
  isTrackVideoManifestExpiring,
  refreshTrackVideoEmbedStream,
} from "./embed-stream-refresh.ts";

type TrackVideoDownloadService = ReturnType<typeof createTrackVideoDownloader>;

interface TrackVideoQueueState {
  trackVideoActive: boolean;
  trackVideoSkipped: boolean;
  currentTrackResourceId: string | null;
  currentTrackTopicOrder: number;
  trackDownloadCancelled: boolean;
  activeTrackDownload: TrackDownloadPlan | null;
}

interface TrackVideoQueueDependencies {
  readonly appState: TrackVideoQueueState;
  readonly videoDownloader: TrackVideoDownloadService;
  readonly collectDocumentSourceUrls: Parameters<typeof topicVideoEntries>[1];
  readonly trackResourceId: (
    topicOrder: number,
    kind: "video" | "subtitle",
    ordinal: number,
  ) => string | null;
  readonly setTrackResourceProgress: (
    resourceId: string | null,
    status: TrackResourceStatus,
    percentage: number,
  ) => void;
  readonly setStatus: (title: string, details?: string) => void;
  readonly skipVideoButton: HTMLButtonElement;
}

export function createTrackVideoQueue(
  dependencies: TrackVideoQueueDependencies,
) {
  const {
    appState,
    videoDownloader,
    collectDocumentSourceUrls,
    trackResourceId,
    setTrackResourceProgress,
    setStatus,
    skipVideoButton,
  } = dependencies;

  const { downloadDirectTrackVideo, runHlsTrackVideo } = videoDownloader;

  async function executeTrackVideoAttempt(
    entry: TrackTopicDownload,
    plan: TrackDownloadPlan,
  ): Promise<Awaited<ReturnType<typeof downloadDirectTrackVideo>>> {
    if (isDirectTrackVideo(entry)) {
      return downloadDirectTrackVideo(entry, plan);
    }

    return runHlsTrackVideo(entry, plan);
  }

  async function refreshVideoLink(
    videoEntry: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    isPrimaryVideo: boolean,
    statusTitle: string,
  ): Promise<TrackTopicDownload | null> {
    setStatus(statusTitle, "Requesting a fresh player link.");

    const refreshed = await refreshTrackVideoEmbedStream(
      videoEntry,
      trackDownload,
    );

    if (refreshed && isPrimaryVideo) {
      appState.activeTrackDownload = applyRefreshedPrimaryVideoToPlan(
        appState.activeTrackDownload,
        refreshed,
      );
    }

    return refreshed;
  }

  async function executeWithEmbedRefreshRetry(
    videoEntry: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    videoResourceId: string | null,
    isPrimaryVideo: boolean,
  ): Promise<Awaited<ReturnType<typeof downloadDirectTrackVideo>>> {
    const canRefresh = Boolean(videoEntry.embedUrl || videoEntry.sourceUrl);

    const proactivelyRefreshed =
      canRefresh && isTrackVideoManifestExpiring(videoEntry)
        ? await refreshVideoLink(
            videoEntry,
            trackDownload,
            isPrimaryVideo,
            "Refreshing expired video link…",
          )
        : null;

    const activeEntry = proactivelyRefreshed || videoEntry;

    try {
      return await executeTrackVideoAttempt(activeEntry, trackDownload);
    } catch (error) {
      if (
        proactivelyRefreshed ||
        appState.trackVideoSkipped ||
        isAbortError(error) ||
        !canRefresh
      ) {
        throw error;
      }

      const refreshed = await refreshVideoLink(
        videoEntry,
        trackDownload,
        isPrimaryVideo,
        "Refreshing video link…",
      );

      if (!refreshed) {
        throw error;
      }

      setTrackResourceProgress(videoResourceId, "downloading", 0);

      return executeTrackVideoAttempt(refreshed, trackDownload);
    }
  }

  async function downloadTrackVideoEntry(
    videoEntry: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    videoResourceId: string | null,
    subtitleResourceId: string | null,
    isPrimaryVideo: boolean,
  ): Promise<
    Awaited<ReturnType<typeof downloadDirectTrackVideo>> & {
      readonly skippedByUser: boolean;
    }
  > {
    appState.trackVideoActive = true;
    appState.trackVideoSkipped = false;
    appState.currentTrackResourceId = videoResourceId;
    setTrackResourceProgress(videoResourceId, "downloading", 0);

    try {
      try {
        const result = await executeWithEmbedRefreshRetry(
          videoEntry,
          trackDownload,
          videoResourceId,
          isPrimaryVideo,
        );

        const skippedByUser = appState.trackVideoSkipped;

        if (skippedByUser) {
          setTrackResourceProgress(videoResourceId, "skipped", 100);
          setTrackResourceProgress(subtitleResourceId, "skipped", 100);
        }

        if (!skippedByUser && result.outcome === "completed") {
          setTrackResourceProgress(
            videoResourceId,
            result.skipped ? "skipped" : "completed",
            100,
          );

          setTrackResourceProgress(subtitleResourceId, "completed", 100);
        }

        appState.trackVideoSkipped = false;

        return { ...result, skippedByUser };
      } catch (error) {
        if (!appState.trackVideoSkipped || !isAbortError(error)) {
          setTrackResourceProgress(
            videoResourceId,
            isAbortError(error) ? "pending" : "failed",
            0,
          );

          throw error;
        }

        setTrackResourceProgress(videoResourceId, "skipped", 100);
        setTrackResourceProgress(subtitleResourceId, "skipped", 100);

        return {
          outcome: "cancelled",
          savedFilename: "",
          skipped: false,
          skippedByUser: true,
        };
      }
    } finally {
      appState.trackVideoActive = false;
      appState.currentTrackResourceId = null;
      skipVideoButton.hidden = true;
      skipVideoButton.disabled = false;
      skipVideoButton.textContent = "Skip video";
    }
  }

  async function runTrackTopicVideos(
    item: TrackTopicDownload,
    initialPlan: TrackDownloadPlan,
    savedVideos: SavedTopicVideoArtifact[],
    activity: {
      hadContent: boolean;
      downloadedAny: boolean;
      skippedVideoCount: number;
    },
  ): Promise<boolean> {
    for (const [videoOrder, videoEntry] of topicVideoEntries(
      item,
      collectDocumentSourceUrls,
    ).entries()) {
      activity.hadContent = true;
      const currentPlan = appState.activeTrackDownload ?? initialPlan;

      const result = await downloadTrackVideoEntry(
        videoEntry,
        currentPlan,
        trackResourceId(appState.currentTrackTopicOrder, "video", videoOrder),
        trackResourceId(
          appState.currentTrackTopicOrder,
          "subtitle",
          videoOrder,
        ),
        videoOrder === 0,
      );

      if (result.skippedByUser) {
        activity.skippedVideoCount += 1;

        setStatus(
          "Video skipped",
          `${videoEntry.title || item.title} was skipped. The Track queue will continue.`,
        );

        continue;
      }

      const { outcome, savedFilename, skipped } = result;

      if (outcome === "cancelled" || appState.trackDownloadCancelled) {
        return false;
      }

      if (!skipped) {
        activity.downloadedAny = true;
      }

      if (videoEntry.sourceUrl) {
        savedVideos.push({
          sourceUrl: videoEntry.sourceUrl,
          filename: savedFilename,
          ...(skipped ? { alreadyDownloaded: true } : {}),
        });
      }
    }

    return true;
  }

  return Object.freeze({ runTrackTopicVideos });
}
