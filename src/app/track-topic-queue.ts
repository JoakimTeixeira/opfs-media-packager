import type {
  SavedTopicVideoArtifact,
  TrackDownloadPlan,
  TrackTopicAttempt,
  TrackTopicDownload,
  TrackTopicFailureKind,
} from "./track-download-types.ts";
import {
  classifyTrackTopicFailure,
  isTopicAlreadyCompleted,
  missingResourcesFailureAttempt,
  type TrackRunStatistics,
} from "./track-download-rules.ts";
import {
  finalizeTrackQueueStatus,
  recordCompletedTrackTopicAttempt,
} from "./track-topic-queue-completion.ts";
import { syncTrackExistingDownloadsForTopic } from "./track-existing-sync.ts";
import {
  trackDownloadModeOrDefault,
  type TrackDownloadMode,
} from "../lib/downloads/download-preferences.ts";
import { countTopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import {
  shouldHaltTrackQueue,
  type TrackQueueState,
} from "../lib/track/track-queue-policy.ts";
import { errorMessageOf, isAbortError } from "../download-display.ts";
import type { DownloadedDocumentRecord } from "./document-types.ts";

export interface TrackQueueTopicContext {
  readonly index: number;
  readonly item: TrackTopicDownload;
  readonly totalTopics: number;
  readonly initialPlan: TrackDownloadPlan;
  readonly queueState: TrackQueueState;
  readonly runStats: TrackRunStatistics;
  readonly failures: string[];
  readonly settledRoots: Set<string>;
}

interface TrackTopicQueueState {
  currentTrackTopicOrder: number;
  activeTrackDownload: TrackDownloadPlan | null;
  trackDownloadCancelled: boolean;
  trackDownloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>;
  trackExistingDownloads: Set<string> | null;
  trackCompletedIndices: Set<number>;
}

interface TrackTopicQueueDependencies {
  readonly appState: TrackTopicQueueState;
  readonly trackDownloadNote: HTMLElement;
  readonly runNonVideoTrackTopic: (
    topic: TrackTopicDownload,
    plan: TrackDownloadPlan,
    mode: TrackDownloadMode,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
  ) => Promise<TrackTopicAttempt>;
  readonly runTrackTopicVideos: (
    topic: TrackTopicDownload,
    plan: TrackDownloadPlan,
    savedVideos: SavedTopicVideoArtifact[],
    activity: {
      hadContent: boolean;
      downloadedAny: boolean;
      skippedVideoCount: number;
      failedResources?: string[];
    },
  ) => Promise<boolean>;
  readonly runDocumentsDownloadPhase: (
    topic: TrackTopicDownload,
    subtitleAlreadyDownloaded: boolean,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
    savedVideos: readonly SavedTopicVideoArtifact[],
  ) => Promise<{
    readonly outcome: "completed" | "cancelled";
    readonly savedCount: number;
    readonly failedDocuments?: readonly string[];
  }>;
  readonly recordCompletedTrackTopic: (
    topic: TrackTopicDownload,
  ) => Promise<void>;
  readonly loadExistingDownloadsIndex: (
    folderPath?: readonly string[],
    options?: { readonly quick?: boolean },
  ) => Promise<Set<string>>;
  readonly setStatus: (title: string, details?: string) => void;
}

function handleTrackTopicAttempt(
  attempt: TrackTopicAttempt,
  context: TrackQueueTopicContext,
  appState: TrackTopicQueueState,
): boolean {
  if (attempt.status === "cancelled") {
    appState.trackDownloadCancelled = true;

    return false;
  }

  if (attempt.status === "completed") {
    recordCompletedTrackTopicAttempt(
      attempt,
      context.queueState,
      context.runStats,
    );

    return true;
  }

  const label = context.item.title || `Topic ${context.index + 1}`;

  context.failures.push(
    attempt.message ? `${label} (${attempt.message})` : label,
  );

  return !shouldHaltTrackQueue(attempt.kind, context.queueState);
}

export function createTrackTopicQueue(
  dependencies: TrackTopicQueueDependencies,
) {
  const {
    appState,
    trackDownloadNote,
    runNonVideoTrackTopic,
    runTrackTopicVideos,
    runDocumentsDownloadPhase,
    recordCompletedTrackTopic,
    loadExistingDownloadsIndex,
    setStatus,
  } = dependencies;

  async function runTrackTopicVideosAndDocuments(
    item: TrackTopicDownload,
    activePlan: TrackDownloadPlan,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
  ): Promise<TrackTopicAttempt> {
    const savedVideos: SavedTopicVideoArtifact[] = [];

    const activity = {
      hadContent: false,
      downloadedAny: false,
      skippedVideoCount: 0,
      failedResources: [] as string[],
    };

    const videosOk = await runTrackTopicVideos(
      item,
      activePlan,
      savedVideos,
      activity,
    );

    if (!videosOk) {
      return Object.freeze({ status: "cancelled" });
    }

    const planAfterVideos = appState.activeTrackDownload ?? activePlan;

    const latestMode = trackDownloadModeOrDefault(
      planAfterVideos.trackDownloadMode,
    );

    if (
      latestMode === "all" &&
      countTopicCompanionDocuments(item.documents) > 0
    ) {
      activity.hadContent = true;

      const documentResult = await runDocumentsDownloadPhase(
        item,
        false,
        downloadedDocumentsByKey,
        savedVideos,
      );

      if (
        documentResult.outcome === "cancelled" ||
        appState.trackDownloadCancelled
      ) {
        return Object.freeze({ status: "cancelled" });
      }

      if (documentResult.savedCount > 0) {
        activity.downloadedAny = true;
      }

      if (documentResult.failedDocuments?.length) {
        activity.failedResources.push(...documentResult.failedDocuments);
      }
    }

    if (activity.failedResources.length > 0) {
      return missingResourcesFailureAttempt(activity.failedResources);
    }

    await recordCompletedTrackTopic(item);

    return Object.freeze({
      status: "completed",
      skippedExisting: activity.hadContent && !activity.downloadedAny,
      skippedVideoCount: activity.skippedVideoCount,
    });
  }

  async function runSingleTrackTopic(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
  ): Promise<TrackTopicAttempt> {
    try {
      const activePlan = appState.activeTrackDownload ?? trackDownload;
      const mode = trackDownloadModeOrDefault(activePlan.trackDownloadMode);

      const videoAvailable =
        Boolean(item.url?.trim()) || Boolean(item.qualityOptions?.length);

      if (mode === "documents" || !videoAvailable) {
        return await runNonVideoTrackTopic(
          item,
          activePlan,
          mode,
          downloadedDocumentsByKey,
        );
      }

      return await runTrackTopicVideosAndDocuments(
        item,
        activePlan,
        downloadedDocumentsByKey,
      );
    } catch (error) {
      if (appState.trackDownloadCancelled || isAbortError(error)) {
        return Object.freeze({ status: "cancelled" });
      }

      console.info("OPFS Media Packager track topic", error);
      const errorText = errorMessageOf(error);

      return Object.freeze({
        status: "failed",
        kind: classifyTrackTopicFailure(errorText),
        message: errorText,
      });
    }
  }

  async function processTrackQueueTopic(
    context: TrackQueueTopicContext,
  ): Promise<boolean> {
    const { index, item, totalTopics, initialPlan, settledRoots } = context;

    appState.currentTrackTopicOrder = index;

    if (isTopicAlreadyCompleted(item, appState.trackCompletedIndices)) {
      return true;
    }

    await syncTrackExistingDownloadsForTopic({
      appState,
      folderPath: item.folderPath,
      settledRoots,
      loadExistingDownloadsIndex,
    });

    const activePlan = appState.activeTrackDownload ?? initialPlan;

    const activeMode = trackDownloadModeOrDefault(activePlan.trackDownloadMode);

    trackDownloadNote.dataset.tone = "info";

    trackDownloadNote.textContent =
      activeMode === "documents"
        ? `Track documents ${index + 1} of ${totalTopics}: ${item.title}`
        : `Track download ${index + 1} of ${totalTopics}: ${item.title}`;

    const attempt = await runSingleTrackTopic(
      item,
      activePlan,
      appState.trackDownloadedDocumentsByKey,
    );

    return handleTrackTopicAttempt(attempt, context, appState);
  }

  return Object.freeze({
    finalizeTrackQueueStatus: (
      totalTopics: number,
      failures: readonly string[],
      haltedKind: TrackTopicFailureKind | null,
      mode?: TrackDownloadMode,
      runStats?: TrackRunStatistics,
    ) =>
      finalizeTrackQueueStatus({
        trackDownloadCancelled: appState.trackDownloadCancelled,
        trackDownloadNote,
        setStatus,
        totalTopics,
        failures,
        haltedKind,
        mode,
        runStats,
      }),
    processTrackQueueTopic,
  });
}
