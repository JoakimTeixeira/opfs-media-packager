import type {
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import {
  emptyTrackErrorMessage,
  isTopicAlreadyCompleted,
  type TrackRunStatistics,
} from "./track-download-rules.ts";
import {
  trackDownloadModeOrDefault,
  type TrackDownloadMode,
} from "../lib/downloads/download-preferences.ts";
import type { TrackQueueState } from "../lib/track/track-queue-policy.ts";
import type { DownloadedDocumentRecord } from "./document-types.ts";
import type { TrackQueueTopicContext } from "./track-topic-queue.ts";

interface TrackDownloadRunnerState {
  activeTrackDownload: TrackDownloadPlan | null;
  trackRunActive: boolean;
  trackDownloadCancelled: boolean;
  trackVideoSkipped: boolean;
  trackCompletedIndices: Set<number>;
  trackDownloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>;
  trackExistingDownloads: Set<string> | null;
  trackExistingDownloadPathsById: Map<number, string>;
  trackFolderSegments: readonly string[];
}

interface BackgroundRefreshHandle {
  readonly promise: Promise<number>;
  readonly cancel: () => void;
}

interface TrackDownloadRunnerDependencies {
  readonly appState: TrackDownloadRunnerState;
  readonly trackDownloadNote: HTMLElement;
  readonly hasResumableTrackPlan: () => boolean;
  readonly updateDownloadButtonLabel: () => void;
  readonly subscribeExistingDownloadEvictions: () => () => void;
  readonly loadExistingDownloadsIndex: (
    folderPath?: readonly string[],
    options?: { readonly quick?: boolean },
  ) => Promise<Set<string>>;
  readonly refreshExistingDownloadsInBackground?: (
    folderPath?: readonly string[],
  ) => BackgroundRefreshHandle;
  readonly seedCompletedTrackDocuments: (
    topics: readonly TrackTopicDownload[],
    completedIndices: ReadonlySet<number>,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
  ) => void;
  readonly withDownloadTabKeepAlive: <T>(
    operation: () => Promise<T>,
  ) => Promise<T>;
  readonly processTrackQueueTopic: (
    context: TrackQueueTopicContext,
  ) => Promise<boolean>;
  readonly setBusy: (busy: boolean, downloadActive?: boolean) => void;
  readonly refreshTrackResourceProgress?: () => void;
  readonly finalizeTrackQueueStatus: (
    totalTopics: number,
    failures: readonly string[],
    haltedKind: TrackQueueState["haltedKind"],
    mode: TrackDownloadMode,
    runStats: TrackRunStatistics,
  ) => void;
}

export function createTrackDownloadRunner(
  dependencies: TrackDownloadRunnerDependencies,
) {
  const {
    appState,
    trackDownloadNote,
    hasResumableTrackPlan,
    updateDownloadButtonLabel,
    subscribeExistingDownloadEvictions,
    loadExistingDownloadsIndex,
    refreshExistingDownloadsInBackground,
    seedCompletedTrackDocuments,
    withDownloadTabKeepAlive,
    processTrackQueueTopic,
    setBusy,
    refreshTrackResourceProgress,
    finalizeTrackQueueStatus,
  } = dependencies;

  /** Downloads the selected track topics in their displayed order. */
  async function runTrackDownloads(
    trackDownload: TrackDownloadPlan,
  ): Promise<void> {
    const initialPlan = appState.activeTrackDownload ?? trackDownload;
    const mode = trackDownloadModeOrDefault(initialPlan.trackDownloadMode);
    const topics = initialPlan.topics || [];

    if (!topics.length) {
      throw new Error(emptyTrackErrorMessage(mode));
    }

    appState.activeTrackDownload = initialPlan;
    appState.trackRunActive = true;
    appState.trackDownloadCancelled = false;
    appState.trackVideoSkipped = false;
    setBusy(true, true);

    for (const completedIndex of initialPlan.completedTopicIndices || []) {
      appState.trackCompletedIndices.add(completedIndex);
    }

    updateDownloadButtonLabel();
    trackDownloadNote.hidden = false;
    const failures: string[] = [];

    const runStats = {
      downloaded: 0,
      skippedExisting: 0,
      skippedVideoCount: 0,
      completedTopics: 0,
    };

    const queueState: TrackQueueState = {
      consecutiveAuthFailures: 0,
      haltedKind: null,
    };

    const firstPendingTopic = topics.find(
      (topic) =>
        !isTopicAlreadyCompleted(topic, appState.trackCompletedIndices),
    );

    const initialFolderPath = firstPendingTopic?.folderPath;
    const unsubscribeEvictions = subscribeExistingDownloadEvictions();
    const settledRoots = new Set<string>();

    const backgroundRefreshHolder: { handle: BackgroundRefreshHandle | null } =
      { handle: null };

    const processedThisRun: TrackTopicDownload[] = [];

    const runTopicPass = async (recordProcessed: boolean): Promise<void> => {
      for (const [index, item] of topics.entries()) {
        if (appState.trackDownloadCancelled) {
          break;
        }

        if (
          recordProcessed &&
          !isTopicAlreadyCompleted(item, appState.trackCompletedIndices)
        ) {
          processedThisRun.push(item);
        }

        const shouldContinue = await processTrackQueueTopic({
          index,
          item,
          totalTopics: topics.length,
          initialPlan,
          queueState,
          runStats,
          failures,
          settledRoots,
        });

        if (!shouldContinue) {
          break;
        }
      }
    };

    const reconcileEvictedDownloads = async (): Promise<void> => {
      if (
        appState.trackDownloadCancelled ||
        queueState.haltedKind ||
        !backgroundRefreshHolder.handle
      ) {
        return;
      }

      const evictedCount = await backgroundRefreshHolder.handle.promise;

      if (evictedCount <= 0 || appState.trackDownloadCancelled) {
        return;
      }

      for (const topic of processedThisRun) {
        if (typeof topic.topicIndex === "number") {
          appState.trackCompletedIndices.delete(topic.topicIndex);
        }
      }

      appState.trackDownloadedDocumentsByKey.clear();

      seedCompletedTrackDocuments(
        topics,
        appState.trackCompletedIndices,
        appState.trackDownloadedDocumentsByKey,
      );

      failures.length = 0;
      runStats.downloaded = 0;
      runStats.skippedExisting = 0;
      runStats.skippedVideoCount = 0;
      runStats.completedTopics = 0;
      await runTopicPass(false);
    };

    try {
      await withDownloadTabKeepAlive(async () => {
        if (firstPendingTopic) {
          appState.trackExistingDownloads = await loadExistingDownloadsIndex(
            initialFolderPath,
            { quick: true },
          );

          settledRoots.add((initialFolderPath?.[0] || "").trim().toLowerCase());

          backgroundRefreshHolder.handle =
            refreshExistingDownloadsInBackground?.(initialFolderPath) ?? null;

          seedCompletedTrackDocuments(
            topics,
            appState.trackCompletedIndices,
            appState.trackDownloadedDocumentsByKey,
          );
        }

        await runTopicPass(true);
        await reconcileEvictedDownloads();
      });
    } finally {
      backgroundRefreshHolder.handle?.cancel();
      unsubscribeEvictions();
      appState.trackRunActive = false;
      appState.trackFolderSegments = [];
      appState.trackExistingDownloads = null;
      appState.trackExistingDownloadPathsById = new Map<number, string>();

      const allCompleted =
        !appState.trackDownloadCancelled &&
        !queueState.haltedKind &&
        !failures.length &&
        !hasResumableTrackPlan();

      if (allCompleted) {
        appState.activeTrackDownload = null;
      }

      setBusy(false);
      refreshTrackResourceProgress?.();
    }

    finalizeTrackQueueStatus(
      topics.length,
      failures,
      queueState.haltedKind,
      mode,
      runStats,
    );
  }

  return Object.freeze({ runTrackDownloads });
}
