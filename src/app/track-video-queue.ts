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
  DEFAULT_TRANSIENT_RETRY_DELAY_MS,
  isTransientDownloadError,
  waitWithAbort,
} from "../lib/downloads/transient-retry.ts";
import type { SubtitleDownloadStatus } from "./track-video-subtitles.ts";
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
  readonly retryDelayMs?: number;
}

function subtitleProgressUpdate(
  status: SubtitleDownloadStatus | undefined,
): readonly [TrackResourceStatus, number] {
  return status === "failed"
    ? ["failed", 0]
    : [status === "skipped" ? "skipped" : "completed", 100];
}

type TrackVideoAttemptResult = Awaited<
  ReturnType<TrackVideoDownloadService["downloadDirectTrackVideo"]>
>;

function executeTrackVideoAttempt(
  videoDownloader: TrackVideoDownloadService,
  entry: TrackTopicDownload,
  plan: TrackDownloadPlan,
): Promise<TrackVideoAttemptResult> {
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

  return videoEntry.url
    ? applyRefreshedExtraVideoToPlan(currentPlan, refreshed, videoEntry.url)
    : currentPlan;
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

interface EmbedRefreshAttemptRequest {
  readonly dependencies: TrackVideoQueueDependencies;
  readonly videoEntry: TrackTopicDownload;
  readonly trackDownload: TrackDownloadPlan;
  readonly videoResourceId: string | null;
  readonly isPrimaryVideo: boolean;
}

async function refreshVideoLink(
  request: EmbedRefreshAttemptRequest,
  videoEntry: TrackTopicDownload,
  statusTitle: string,
  options: RefreshTrackVideoOptions = {},
): Promise<TrackTopicDownload | null> {
  const { dependencies, trackDownload, isPrimaryVideo } = request;

  dependencies.setStatus(statusTitle, "Requesting a fresh player link.");

  const refreshed = await refreshTrackVideoEmbedStream(
    videoEntry,
    trackDownload,
    { isPrimary: isPrimaryVideo, ...options },
  );

  if (refreshed) {
    dependencies.appState.activeTrackDownload = applyRefreshedVideoToPlan(
      dependencies.appState.activeTrackDownload,
      videoEntry,
      refreshed,
      isPrimaryVideo,
    );
  }

  return refreshed;
}

async function recoverFailedVideoAttempt(
  request: EmbedRefreshAttemptRequest,
  activeEntry: TrackTopicDownload,
  proactivelyRefreshed: TrackTopicDownload | null,
  canRefresh: boolean,
  error: unknown,
): Promise<TrackVideoAttemptResult> {
  const { dependencies, trackDownload, videoResourceId } = request;

  const { appState, videoDownloader, setTrackResourceProgress, setStatus } =
    dependencies;

  const refreshOptions = proactivelyRefreshed ? { forceRescan: true } : {};

  const refreshed = canRefresh
    ? await refreshVideoLink(
        request,
        activeEntry,
        "Refreshing video link…",
        refreshOptions,
      )
    : null;

  if (refreshed) {
    setTrackResourceProgress(videoResourceId, "downloading", 0);

    return executeTrackVideoAttempt(videoDownloader, refreshed, trackDownload);
  }

  if (!isTransientDownloadError(error)) {
    throw error;
  }

  setStatus(
    "Retrying video download…",
    "Trying once more after a temporary error.",
  );

  setTrackResourceProgress(videoResourceId, "downloading", 0);

  await waitWithAbort(
    dependencies.retryDelayMs ?? DEFAULT_TRANSIENT_RETRY_DELAY_MS,
  );

  if (appState.trackVideoSkipped || appState.trackDownloadCancelled) {
    throw error;
  }

  return executeTrackVideoAttempt(videoDownloader, activeEntry, trackDownload);
}

async function executeWithEmbedRefreshRetry(
  request: EmbedRefreshAttemptRequest,
): Promise<TrackVideoAttemptResult> {
  const { dependencies, videoEntry, trackDownload } = request;
  const { appState, videoDownloader } = dependencies;
  const canRefresh = canRefreshVideoEntry(videoEntry, trackDownload);

  const proactivelyRefreshed =
    canRefresh && isTrackVideoManifestExpiring(videoEntry)
      ? await refreshVideoLink(
          request,
          videoEntry,
          "Refreshing expired video link…",
        )
      : null;

  const activeEntry = proactivelyRefreshed || videoEntry;

  try {
    return await executeTrackVideoAttempt(
      videoDownloader,
      activeEntry,
      trackDownload,
    );
  } catch (error) {
    if (appState.trackVideoSkipped || isAbortError(error)) {
      throw error;
    }

    return recoverFailedVideoAttempt(
      request,
      activeEntry,
      proactivelyRefreshed,
      canRefresh,
      error,
    );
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
  ): Promise<TrackVideoAttemptResult & { readonly skippedByUser: boolean }> {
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

          setTrackResourceProgress(
            subtitleResourceId,
            ...subtitleProgressUpdate(result.subtitleStatus),
          );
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
      failedResources?: string[];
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

      const { outcome, savedFilename, skipped, subtitleStatus } = result;

      if (outcome === "cancelled" || appState.trackDownloadCancelled) {
        return false;
      }

      if (subtitleStatus === "failed") {
        activity.failedResources?.push(
          `${videoEntry.title || item.title} subtitle`,
        );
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
