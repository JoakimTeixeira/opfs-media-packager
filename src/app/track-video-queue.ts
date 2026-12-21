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
  applyRefreshedExtraVideoToPlan,
  applyRefreshedPrimaryVideoToPlan,
  isTrackVideoManifestExpiring,
  refreshTrackVideoEmbedStream,
  trackTopicForEntry,
  type RefreshTrackVideoOptions,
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

function executeTrackVideoAttempt(
  videoDownloader: TrackVideoDownloadService,
  entry: TrackTopicDownload,
  plan: TrackDownloadPlan,
): Promise<
  Awaited<ReturnType<TrackVideoDownloadService["downloadDirectTrackVideo"]>>
> {
  if (isDirectTrackVideo(entry)) {
    return videoDownloader.downloadDirectTrackVideo(entry, plan);
  }

  return videoDownloader.runHlsTrackVideo(entry, plan);
}

function applyRefreshedVideoToPlan(
  currentPlan: TrackDownloadPlan | null,
  videoEntry: TrackTopicDownload,
  refreshed: TrackTopicDownload,
  isPrimaryVideo: boolean,
): TrackDownloadPlan | null {
  if (isPrimaryVideo) {
    return applyRefreshedPrimaryVideoToPlan(currentPlan, refreshed);
  }

  if (!videoEntry.url) {
    return currentPlan;
  }

  return applyRefreshedExtraVideoToPlan(currentPlan, refreshed, videoEntry.url);
}

function canRefreshVideoEntry(
  videoEntry: TrackTopicDownload,
  trackDownload: TrackDownloadPlan,
): boolean {
  return Boolean(
    videoEntry.embedUrl ||
    videoEntry.sourceUrl ||
    trackTopicForEntry(videoEntry, trackDownload),
  );
}

interface RefreshVideoLinkRequest {
  readonly appState: TrackVideoQueueState;
  readonly setStatus: TrackVideoQueueDependencies["setStatus"];
  readonly videoEntry: TrackTopicDownload;
  readonly trackDownload: TrackDownloadPlan;
  readonly isPrimaryVideo: boolean;
  readonly statusTitle: string;
  readonly options?: RefreshTrackVideoOptions;
}

async function refreshVideoLink(
  request: RefreshVideoLinkRequest,
): Promise<TrackTopicDownload | null> {
  const {
    appState,
    setStatus,
    videoEntry,
    trackDownload,
    isPrimaryVideo,
    statusTitle,
    options = {},
  } = request;

  setStatus(statusTitle, "Requesting a fresh player link.");

  const refreshed = await refreshTrackVideoEmbedStream(
    videoEntry,
    trackDownload,
    { isPrimary: isPrimaryVideo, ...options },
  );

  if (refreshed) {
    appState.activeTrackDownload = applyRefreshedVideoToPlan(
      appState.activeTrackDownload,
      videoEntry,
      refreshed,
      isPrimaryVideo,
    );
  }

  return refreshed;
}

interface EmbedRefreshAttemptRequest {
  readonly dependencies: TrackVideoQueueDependencies;
  readonly videoEntry: TrackTopicDownload;
  readonly trackDownload: TrackDownloadPlan;
  readonly videoResourceId: string | null;
  readonly isPrimaryVideo: boolean;
}

async function executeWithEmbedRefreshRetry(
  request: EmbedRefreshAttemptRequest,
): Promise<
  Awaited<ReturnType<TrackVideoDownloadService["downloadDirectTrackVideo"]>>
> {
  const {
    dependencies: {
      appState,
      videoDownloader,
      setTrackResourceProgress,
      setStatus,
    },
    videoEntry,
    trackDownload,
    videoResourceId,
    isPrimaryVideo,
  } = request;

  const canRefresh = canRefreshVideoEntry(videoEntry, trackDownload);

  const proactivelyRefreshed =
    canRefresh && isTrackVideoManifestExpiring(videoEntry)
      ? await refreshVideoLink({
          appState,
          setStatus,
          videoEntry,
          trackDownload,
          isPrimaryVideo,
          statusTitle: "Refreshing expired video link…",
        })
      : null;

  const activeEntry = proactivelyRefreshed || videoEntry;

  try {
    return await executeTrackVideoAttempt(
      videoDownloader,
      activeEntry,
      trackDownload,
    );
  } catch (error) {
    if (appState.trackVideoSkipped || isAbortError(error) || !canRefresh) {
      throw error;
    }

    const refreshed = await refreshVideoLink({
      appState,
      setStatus,
      videoEntry: activeEntry,
      trackDownload,
      isPrimaryVideo,
      statusTitle: "Refreshing video link…",
      options: proactivelyRefreshed ? { forceRescan: true } : {},
    });

    if (!refreshed) {
      throw error;
    }

    setTrackResourceProgress(videoResourceId, "downloading", 0);

    return executeTrackVideoAttempt(videoDownloader, refreshed, trackDownload);
  }
}

export function createTrackVideoQueue(
  dependencies: TrackVideoQueueDependencies,
) {
  const {
    appState,
    collectDocumentSourceUrls,
    trackResourceId,
    setTrackResourceProgress,
    setStatus,
    skipVideoButton,
  } = dependencies;

  async function downloadTrackVideoEntry(
    videoEntry: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    videoResourceId: string | null,
    subtitleResourceId: string | null,
    isPrimaryVideo: boolean,
  ): Promise<
    Awaited<
      ReturnType<TrackVideoDownloadService["downloadDirectTrackVideo"]>
    > & {
      readonly skippedByUser: boolean;
    }
  > {
    appState.trackVideoActive = true;
    appState.trackVideoSkipped = false;
    appState.currentTrackResourceId = videoResourceId;
    setTrackResourceProgress(videoResourceId, "downloading", 0);

    try {
      try {
        const result = await executeWithEmbedRefreshRetry({
          dependencies,
          videoEntry,
          trackDownload,
          videoResourceId,
          isPrimaryVideo,
        });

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
