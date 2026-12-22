import type {
  TrackTopicAttempt,
  TrackTopicFailureKind,
} from "./track-download-types.ts";
import {
  completedTrackDetails,
  type TrackRunStatistics,
} from "./track-download-rules.ts";
import {
  DEFAULT_DOWNLOAD_PREFERENCES,
  type TrackDownloadMode,
} from "../lib/downloads/download-preferences.ts";
import type { TrackQueueState } from "../lib/track/track-queue-policy.ts";

export function recordCompletedTrackTopicAttempt(
  attempt: Extract<TrackTopicAttempt, { status: "completed" }>,
  queueState: TrackQueueState,
  runStats: TrackRunStatistics,
): void {
  queueState.consecutiveAuthFailures = 0;
  runStats.completedTopics += 1;
  runStats.skippedVideoCount += attempt.skippedVideoCount || 0;

  if (attempt.skippedExisting) {
    runStats.skippedExisting += 1;

    return;
  }

  runStats.downloaded += 1;
}

function setCompletedTrackDownloadNote(
  trackDownloadNote: HTMLElement,
  totalTopics: number,
  topicWord: string,
  runStats: TrackRunStatistics,
): void {
  if (runStats.skippedVideoCount > 0) {
    trackDownloadNote.textContent = `${runStats.skippedVideoCount} video${runStats.skippedVideoCount === 1 ? "" : "s"} skipped by request.`;

    return;
  }

  if (runStats.skippedExisting > 0 && runStats.downloaded === 0) {
    trackDownloadNote.textContent = `${totalTopics} ${topicWord} completed · already present.`;

    return;
  }

  if (runStats.skippedExisting > 0) {
    trackDownloadNote.textContent = `${runStats.downloaded} saved · ${runStats.skippedExisting} completed from existing files.`;

    return;
  }

  trackDownloadNote.textContent = `${totalTopics} ${topicWord} saved.`;
}

interface FinalizeTrackQueueStatusOptions {
  readonly trackDownloadCancelled: boolean;
  readonly trackDownloadNote: HTMLElement;
  readonly setStatus: (title: string, details?: string) => void;
  readonly totalTopics: number;
  readonly failures: readonly string[];
  readonly haltedKind: TrackTopicFailureKind | null;
  readonly mode?: TrackDownloadMode;
  readonly runStats?: TrackRunStatistics;
}

export function finalizeTrackQueueStatus({
  trackDownloadCancelled,
  trackDownloadNote,
  setStatus,
  totalTopics,
  failures,
  haltedKind,
  mode = DEFAULT_DOWNLOAD_PREFERENCES.trackDownloadMode,
  runStats,
}: FinalizeTrackQueueStatusOptions): void {
  const finalRunStats = runStats ?? {
    downloaded: totalTopics,
    skippedExisting: 0,
    skippedVideoCount: 0,
    completedTopics: totalTopics,
  };

  const documentsOnly = mode === "documents";
  const scope = documentsOnly ? "Track documents" : "Track download";
  const topicWord = totalTopics === 1 ? "topic" : "topics";

  if (trackDownloadCancelled) {
    const target = documentsOnly ? "companion documents" : "topics";

    setStatus(
      `${scope} cancelled`,
      `Completed ${target} remain in their track folders.`,
    );

    trackDownloadNote.dataset.tone = "warning";
    trackDownloadNote.textContent = `${scope} queue cancelled. Adjust settings and click Resume track to continue.`;

    return;
  }

  if (haltedKind === "rate-limited") {
    setStatus(
      "Track download paused — rate limit reached",
      "The media server temporarily rate-limited requests. Completed topics were kept; reload this tab or click Resume track after a few minutes.",
    );

    trackDownloadNote.dataset.tone = "warning";

    trackDownloadNote.textContent =
      "Track queue paused on HTTP 429/503; completed topics were kept.";

    return;
  }

  if (haltedKind === "unauthorized") {
    setStatus(
      "Track download paused: access denied",
      "Sign in again and refresh the source page, then select Resume track. Completed topics are kept.",
    );

    trackDownloadNote.dataset.tone = "error";

    trackDownloadNote.textContent =
      "The server denied access to two topics. Refresh your session before resuming.";

    return;
  }

  if (failures.length) {
    const failedWord = failures.length === 1 ? "topic" : "topics";
    const unit = documentsOnly ? "topics had documents" : "videos were";

    setStatus(
      `${scope} finished with errors`,
      `${totalTopics - failures.length} of ${totalTopics} ${unit} saved. Refresh the affected page or click Resume track to retry.`,
    );

    const detailSuffix = failures[0] ? ` First error: ${failures[0]}.` : "";

    trackDownloadNote.dataset.tone = "error";
    trackDownloadNote.textContent = `${failures.length} ${failedWord} failed; completed topics were kept.${detailSuffix}`;

    return;
  }

  const completedDetails = completedTrackDetails(
    totalTopics,
    topicWord,
    mode,
    finalRunStats,
  );

  setStatus(`${scope} finished`, completedDetails);
  trackDownloadNote.dataset.tone = "success";

  setCompletedTrackDownloadNote(
    trackDownloadNote,
    totalTopics,
    topicWord,
    finalRunStats,
  );
}
