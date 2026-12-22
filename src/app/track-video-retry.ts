import type {
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import type { TrackVideoQueueDependencies } from "./track-video-queue.ts";
import { isDirectTrackVideo } from "./track-download-rules.ts";
import { isAbortError } from "../download-display.ts";
import {
  DEFAULT_TRANSIENT_RETRY_DELAY_MS,
  isRetryableAssetError,
  MAX_ASSET_DOWNLOAD_RETRIES,
  retryTransientDownload,
} from "../lib/downloads/transient-retry.ts";
import {
  applyRefreshedExtraVideoToPlan,
  applyRefreshedPrimaryVideoToPlan,
  isTrackVideoManifestExpiring,
  refreshTrackVideoEmbedStream,
  trackTopicForEntry,
  type RefreshTrackVideoOptions,
} from "./embed-stream-refresh.ts";

type TrackVideoDownloadService = TrackVideoQueueDependencies["videoDownloader"];

export type TrackVideoAttemptResult = Awaited<
  ReturnType<TrackVideoDownloadService["downloadDirectTrackVideo"]>
>;

function executeTrackVideoAttempt(
  videoDownloader: TrackVideoDownloadService,
  entry: TrackTopicDownload,
  plan: TrackDownloadPlan,
  onSubtitleRetry?: (retry: number) => void,
): Promise<TrackVideoAttemptResult> {
  if (isDirectTrackVideo(entry)) {
    return onSubtitleRetry
      ? videoDownloader.downloadDirectTrackVideo(entry, plan, onSubtitleRetry)
      : videoDownloader.downloadDirectTrackVideo(entry, plan);
  }

  return onSubtitleRetry
    ? videoDownloader.runHlsTrackVideo(entry, plan, onSubtitleRetry)
    : videoDownloader.runHlsTrackVideo(entry, plan);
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
  readonly subtitleResourceId: string | null;
  readonly subtitleRetries: { count: number };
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

export async function executeWithEmbedRefreshRetry(
  request: EmbedRefreshAttemptRequest,
): Promise<TrackVideoAttemptResult> {
  const { dependencies, videoEntry, trackDownload, videoResourceId } = request;

  const { appState, videoDownloader, setTrackResourceProgress, setStatus } =
    dependencies;

  const canRefresh = canRefreshVideoEntry(videoEntry, trackDownload);
  const state = { entry: videoEntry, retry: 0, proactivelyRefreshed: false };

  if (canRefresh && isTrackVideoManifestExpiring(videoEntry)) {
    const refreshed = await refreshVideoLink(
      request,
      videoEntry,
      "Refreshing expired video link…",
    );

    state.entry = refreshed || videoEntry;
    state.proactivelyRefreshed = Boolean(refreshed);
  }

  try {
    return await retryTransientDownload(
      async () => {
        if (appState.trackVideoSkipped || appState.trackDownloadCancelled) {
          throw new DOMException("Download cancelled", "AbortError");
        }

        if (state.retry > 0 && canRefresh) {
          state.entry =
            (await refreshVideoLink(
              request,
              state.entry,
              "Refreshing video link…",
              { forceRescan: state.retry > 1 || state.proactivelyRefreshed },
            )) || state.entry;
        }

        const onSubtitleRetry = (retry: number): void => {
          request.subtitleRetries.count = retry;

          setTrackResourceProgress(
            request.subtitleResourceId,
            "downloading",
            0,
            `Retry ${retry} of ${MAX_ASSET_DOWNLOAD_RETRIES}`,
          );
        };

        return executeTrackVideoAttempt(
          videoDownloader,
          state.entry,
          trackDownload,
          state.entry.subtitles?.length ? onSubtitleRetry : undefined,
        );
      },
      {
        maxRetries: MAX_ASSET_DOWNLOAD_RETRIES,
        delayMs: dependencies.retryDelayMs ?? DEFAULT_TRANSIENT_RETRY_DELAY_MS,
        retryError: isRetryableAssetError,
        onRetry: (retry) => {
          state.retry = retry;

          setTrackResourceProgress(
            videoResourceId,
            "downloading",
            0,
            `Retry ${retry} of ${MAX_ASSET_DOWNLOAD_RETRIES}`,
          );

          setStatus(
            "Retrying video download…",
            `Retry ${retry} of ${MAX_ASSET_DOWNLOAD_RETRIES}.`,
          );
        },
      },
    );
  } catch (error) {
    if (!isAbortError(error) && !appState.trackVideoSkipped) {
      setTrackResourceProgress(
        videoResourceId,
        "failed",
        0,
        `Failed after ${state.retry} retries`,
      );
    }

    throw error;
  }
}
