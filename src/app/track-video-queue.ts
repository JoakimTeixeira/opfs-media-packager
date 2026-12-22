import type {
  SavedTopicVideoArtifact,
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import {
  classifyTrackTopicFailure,
  topicVideoEntries,
} from "./track-download-rules.ts";
import type { TrackResourceStatus } from "../lib/downloads/track-resources.ts";
import type { createTrackVideoDownloader } from "./track-video-download.ts";
import { errorMessageOf, isAbortError } from "../download-display.ts";
import type { SubtitleDownloadStatus } from "./track-video-subtitles.ts";
import {
  executeWithEmbedRefreshRetry,
  type TrackVideoAttemptResult,
} from "./track-video-retry.ts";

type TrackVideoDownloadService = ReturnType<typeof createTrackVideoDownloader>;

interface TrackVideoQueueState {
  trackVideoActive: boolean;
  trackVideoSkipped: boolean;
  currentTrackResourceId: string | null;
  currentTrackTopicOrder: number;
  trackDownloadCancelled: boolean;
  activeTrackDownload: TrackDownloadPlan | null;
}

export interface TrackVideoQueueDependencies {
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
    detail?: string,
  ) => void;
  readonly setStatus: (title: string, details?: string) => void;
  readonly skipVideoButton: HTMLButtonElement;
  readonly retryDelayMs?: number;
}

interface TrackVideoActivity {
  hadContent: boolean;
  downloadedAny: boolean;
  skippedVideoCount: number;
  failedResources?: string[];
}

function subtitleProgressUpdate(
  status: SubtitleDownloadStatus | undefined,
): readonly [TrackResourceStatus, number] {
  return status === "failed" ? ["failed", 0] : ["completed", 100];
}

function reportSubtitleProgress(
  setProgress: TrackVideoQueueDependencies["setTrackResourceProgress"],
  resourceId: string | null,
  status: SubtitleDownloadStatus | undefined,
  retries: number,
): void {
  if (status === "failed") {
    setProgress(resourceId, "failed", 0, `Failed after ${retries} retries`);

    return;
  }

  setProgress(resourceId, ...subtitleProgressUpdate(status));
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
    const subtitleRetries = { count: 0 };

    setTrackResourceProgress(videoResourceId, "downloading", 0);

    try {
      const result = await executeWithEmbedRefreshRetry({
        dependencies,
        videoEntry,
        trackDownload,
        videoResourceId,
        isPrimaryVideo,
        subtitleResourceId,
        subtitleRetries,
      });

      const skippedByUser = appState.trackVideoSkipped;

      if (skippedByUser) {
        setTrackResourceProgress(videoResourceId, "skipped", 100);
        setTrackResourceProgress(subtitleResourceId, "skipped", 100);
      }

      if (!skippedByUser && result.outcome === "completed") {
        setTrackResourceProgress(videoResourceId, "completed", 100);

        reportSubtitleProgress(
          setTrackResourceProgress,
          subtitleResourceId,
          result.subtitleStatus,
          subtitleRetries.count,
        );
      }

      appState.trackVideoSkipped = false;

      return { ...result, skippedByUser };
    } catch (error) {
      if (!appState.trackVideoSkipped || !isAbortError(error)) {
        if (isAbortError(error)) {
          setTrackResourceProgress(videoResourceId, "pending", 0);
        }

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
    } finally {
      appState.trackVideoActive = false;
      appState.currentTrackResourceId = null;
      skipVideoButton.hidden = true;
      skipVideoButton.disabled = false;
      skipVideoButton.textContent = "Skip video";
    }
  }

  async function attemptVideoEntry(
    videoEntry: TrackTopicDownload,
    currentPlan: TrackDownloadPlan,
    videoOrder: number,
  ) {
    try {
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

      return { result } as const;
    } catch (error) {
      if (appState.trackDownloadCancelled || isAbortError(error)) {
        return { cancelled: true } as const;
      }

      if (classifyTrackTopicFailure(errorMessageOf(error)) !== "topic") {
        throw error;
      }

      setTrackResourceProgress(
        trackResourceId(
          appState.currentTrackTopicOrder,
          "subtitle",
          videoOrder,
        ),
        "failed",
        0,
        "Video download failed",
      );

      return { failed: true } as const;
    }
  }

  async function runTrackTopicVideos(
    item: TrackTopicDownload,
    initialPlan: TrackDownloadPlan,
    savedVideos: SavedTopicVideoArtifact[],
    activity: TrackVideoActivity,
  ): Promise<boolean> {
    for (const [videoOrder, videoEntry] of topicVideoEntries(
      item,
      collectDocumentSourceUrls,
    ).entries()) {
      activity.hadContent = true;
      const currentPlan = appState.activeTrackDownload ?? initialPlan;

      const attempt = await attemptVideoEntry(
        videoEntry,
        currentPlan,
        videoOrder,
      );

      if ("cancelled" in attempt) {
        return false;
      }

      if ("failed" in attempt) {
        activity.failedResources?.push(
          videoEntry.title || item.title || "Video",
        );

        continue;
      }

      if (
        !recordVideoOutcome(
          attempt.result,
          videoEntry,
          item,
          savedVideos,
          activity,
        )
      ) {
        return false;
      }
    }

    return true;
  }

  function recordVideoOutcome(
    result: TrackVideoAttemptResult & { readonly skippedByUser: boolean },
    videoEntry: TrackTopicDownload,
    item: TrackTopicDownload,
    savedVideos: SavedTopicVideoArtifact[],
    activity: TrackVideoActivity,
  ): boolean {
    if (result.skippedByUser) {
      activity.skippedVideoCount += 1;

      setStatus(
        "Video skipped",
        `${videoEntry.title || item.title} was skipped. The Track queue will continue.`,
      );

      return true;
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

    return true;
  }

  return Object.freeze({ runTrackTopicVideos });
}
