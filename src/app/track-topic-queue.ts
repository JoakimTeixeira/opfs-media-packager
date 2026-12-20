import type {
  SavedTopicVideoArtifact,
  TrackDownloadPlan,
  TrackTopicAttempt,
  TrackTopicDownload,
  TrackTopicFailureKind,
} from "./track-download-types.ts";
import {
  classifyTrackTopicFailure,
  completedTrackDetails,
  isTopicAlreadyCompleted,
  type TrackRunStatistics,
} from "./track-download-rules.ts";
import {
  recordCompletedTrackTopicAttempt,
  setCompletedTrackDownloadNote,
} from "./track-topic-queue-completion.ts";
import {
  DEFAULT_DOWNLOAD_PREFERENCES,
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

interface FinalizeTrackQueueStatusOptions {
  readonly appState: TrackTopicQueueState;
  readonly trackDownloadNote: HTMLElement;
  readonly setStatus: (title: string, details?: string) => void;
  readonly totalTopics: number;
  readonly failures: readonly string[];
  readonly haltedKind: TrackTopicFailureKind | null;
  readonly mode?: TrackDownloadMode;
  readonly runStats?: TrackRunStatistics;
}

function finalizeTrackQueueStatus({
  appState,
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

  if (appState.trackDownloadCancelled) {
    const target = documentsOnly ? "companion documents" : "topics";

    setStatus(
      `${scope} cancelled`,
      `Completed ${target} remain in their track folders.`,
    );

    trackDownloadNote.textContent = `${scope} queue cancelled. Adjust settings and click Resume track to continue.`;

    return;
  }

  if (haltedKind === "rate-limited") {
    setStatus(
      "Track download paused — rate limit reached",
      "The media server temporarily rate-limited requests. Completed topics were kept; reload this tab or click Resume track after a few minutes.",
    );

    trackDownloadNote.textContent =
      "Track queue paused on HTTP 429/503; completed topics were kept.";

    return;
  }

  if (haltedKind === "unauthorized") {
    setStatus(
      "Track download paused: access denied",
      "Sign in again and refresh the source page, then select Resume track. Completed topics are kept.",
    );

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

  setCompletedTrackDownloadNote(
    trackDownloadNote,
    totalTopics,
    topicWord,
    finalRunStats,
  );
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

    const rootKey = (item.folderPath?.[0] || "").trim().toLowerCase();
    const quick = settledRoots.has(rootKey);

    settledRoots.add(rootKey);

    appState.trackExistingDownloads = await loadExistingDownloadsIndex(
      item.folderPath,
      { quick },
    );

    const activePlan = appState.activeTrackDownload ?? initialPlan;

    const activeMode = trackDownloadModeOrDefault(activePlan.trackDownloadMode);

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
        appState,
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
