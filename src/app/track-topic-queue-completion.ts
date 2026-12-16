import type { TrackTopicAttempt } from "./track-download-types.ts";
import type { TrackRunStatistics } from "./track-download-rules.ts";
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

export function setCompletedTrackDownloadNote(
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
    trackDownloadNote.textContent = `${totalTopics} ${topicWord} already downloaded (skipped).`;

    return;
  }

  if (runStats.skippedExisting > 0) {
    trackDownloadNote.textContent = `${runStats.downloaded} saved · ${runStats.skippedExisting} skipped (already present).`;

    return;
  }

  trackDownloadNote.textContent = `${totalTopics} ${topicWord} saved.`;
}
