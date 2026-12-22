import type {
  SavedTopicVideoArtifact,
  TrackDownloadPlan,
  TrackTopicAttempt,
  TrackTopicDownload,
  TopicResourceDownloadOptions,
} from "./track-download-types.ts";
import type { TrackDownloadMode } from "../lib/downloads/download-preferences.ts";
import type { TrackResourceKind } from "../lib/downloads/track-resources.ts";
import {
  type countTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import type { DownloadedDocumentRecord } from "./document-types.ts";
import { isAbortError } from "../download-display.ts";
import { missingResourcesFailureAttempt } from "./track-download-rules.ts";
import { createNonvideoTopicSubtitleService } from "./nonvideo-topic-subtitle.ts";
import type {
  NonvideoTopicDownloadState,
  NonvideoTopicSubtitleDependencies,
} from "./nonvideo-topic-download-types.ts";

type DocumentDownloadOptions = TopicResourceDownloadOptions;

interface NonvideoTopicDownloadDependencies extends NonvideoTopicSubtitleDependencies {
  readonly appState: NonvideoTopicDownloadState;
  readonly elements: {
    readonly videoTitle: HTMLElement;
    readonly sourceHost: HTMLElement;
    readonly formatNote: HTMLElement;
    readonly subtitleNote: HTMLElement;
    readonly progress: HTMLProgressElement;
  };
  readonly trackResourceId: (
    topicOrder: number,
    kind: TrackResourceKind,
    ordinal: number,
  ) => string | null;
  readonly countTopicCompanionDocuments: typeof countTopicCompanionDocuments;
  readonly downloadTopicCompanionDocuments: (
    topicTitle: string,
    documents: TopicCompanionDocuments | undefined,
    signal: AbortSignal,
    options?: DocumentDownloadOptions,
  ) => Promise<number>;
  readonly recordCompletedTrackTopic: (
    item: TrackTopicDownload,
  ) => Promise<void>;
}

interface NonvideoTopicActivity {
  hadContent: boolean;
  downloadedAny: boolean;
  failedResources: string[];
}

function configureDocumentsOnlyProgress(
  item: TrackTopicDownload,
  topicTitle: string,
  countCompanionDocuments: NonvideoTopicDownloadDependencies["countTopicCompanionDocuments"],
  progress: HTMLProgressElement,
  setStatus: (title: string, details?: string) => void,
): void {
  const totalSteps = Math.max(countCompanionDocuments(item.documents), 1);

  setStatus("Downloading companion documents…", topicTitle);
  progress.max = totalSteps;
  progress.value = 0;
}

function setDocumentsOnlyCompletionStatus(
  savedCount: number,
  progress: HTMLProgressElement,
  currentDownloadSubfolder: () => string,
  setStatus: (title: string, details?: string) => void,
): void {
  progress.value = progress.max;

  const downloadFolder = `Downloads / ${currentDownloadSubfolder()}`;
  const hasSavedFiles = savedCount > 0;

  const statusTitle = hasSavedFiles
    ? "Companion documents finished"
    : "Companion documents already present";

  const fileLabel = savedCount === 1 ? "file" : "files";

  const statusDetails = hasSavedFiles
    ? `${savedCount} ${fileLabel} saved to ${downloadFolder}.`
    : `All companion documents already exist in ${downloadFolder}.`;

  setStatus(statusTitle, statusDetails);
}

async function runNonvideoDocumentsPhase(
  item: TrackTopicDownload,
  documentsOnly: boolean,
  downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
  savedVideos: readonly SavedTopicVideoArtifact[],
  dependencies: NonvideoTopicDownloadDependencies,
): Promise<{
  readonly outcome: "completed" | "cancelled";
  readonly savedCount: number;
  readonly failedDocuments?: readonly string[];
}> {
  const { appState } = dependencies;
  const controller = new AbortController();
  const failedDocuments: string[] = [];

  appState.controller = controller;
  dependencies.setBusy(true, true);

  return dependencies.withDownloadTabKeepAlive(async () => {
    try {
      const topicTitle = item.title || "Topic";

      if (documentsOnly) {
        configureDocumentsOnlyProgress(
          item,
          topicTitle,
          dependencies.countTopicCompanionDocuments,
          dependencies.elements.progress,
          dependencies.setStatus,
        );
      }

      const savedCount = await dependencies.downloadTopicCompanionDocuments(
        topicTitle,
        item.documents,
        controller.signal,
        {
          topicOrder: appState.currentTrackTopicOrder,
          resourceIdFor: (kind, ordinal) =>
            dependencies.trackResourceId(
              appState.currentTrackTopicOrder,
              kind,
              ordinal,
            ),
          onResourceState: dependencies.setTrackResourceProgress,
          downloadedDocumentsByKey,
          currentFolderPath: item.folderPath || [],
          savedVideos,
          extraVideoSources: (item.extraVideos ?? []).map(
            (extra) => extra.sourceUrl,
          ),
          onDocumentFailed: (label) => failedDocuments.push(label),
          ...(documentsOnly
            ? {
                onStepDone: () => {
                  dependencies.elements.progress.value = Math.min(
                    dependencies.elements.progress.value + 1,
                    dependencies.elements.progress.max,
                  );
                },
              }
            : {}),
        },
      );

      if (appState.trackDownloadCancelled || controller.signal.aborted) {
        return { outcome: "cancelled", savedCount: 0 };
      }

      if (documentsOnly) {
        setDocumentsOnlyCompletionStatus(
          savedCount,
          dependencies.elements.progress,
          dependencies.currentDownloadSubfolder,
          dependencies.setStatus,
        );
      }

      return { outcome: "completed", savedCount, failedDocuments };
    } catch (error) {
      if (appState.trackDownloadCancelled || isAbortError(error)) {
        dependencies.setStatus(
          "Download cancelled",
          "Remaining companion documents were skipped.",
        );

        return { outcome: "cancelled", savedCount: 0 };
      }

      throw error;
    } finally {
      appState.controller = null;
      dependencies.setBusy(false);
    }
  });
}

export function createNonvideoTopicDownloadService(
  dependencies: NonvideoTopicDownloadDependencies,
) {
  const {
    appState,
    elements,
    trackResourceId,
    setTrackResourceProgress,
    setBusy,
    withDownloadTabKeepAlive,
    setStatus,
    currentDownloadSubfolder,
    isAlreadyDownloadedFile,
    subtitleText,
    saveBrowserDownload,
    countTopicCompanionDocuments,
    recordCompletedTrackTopic,
  } = dependencies;

  const { downloadTrackSubtitleResource } = createNonvideoTopicSubtitleService({
    appState,
    setTrackResourceProgress,
    setBusy,
    withDownloadTabKeepAlive,
    setStatus,
    currentDownloadSubfolder,
    isAlreadyDownloadedFile,
    subtitleText,
    saveBrowserDownload,
  });

  async function runDocumentsDownloadPhase(
    item: TrackTopicDownload,
    documentsOnly: boolean,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
    savedVideos: readonly SavedTopicVideoArtifact[] = [],
  ): Promise<{
    readonly outcome: "completed" | "cancelled";
    readonly savedCount: number;
    readonly failedDocuments?: readonly string[];
  }> {
    return runNonvideoDocumentsPhase(
      item,
      documentsOnly,
      downloadedDocumentsByKey,
      savedVideos,
      dependencies,
    );
  }

  async function downloadNonVideoSubtitles(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    mode: TrackDownloadMode,
    activity: NonvideoTopicActivity,
  ): Promise<boolean> {
    if (
      mode === "documents" ||
      !item.subtitles?.length ||
      trackDownload.subtitleDownloadPreference === "none"
    ) {
      return false;
    }

    activity.hadContent = true;

    const subtitleResourceId = trackResourceId(
      appState.currentTrackTopicOrder,
      "subtitle",
      0,
    );

    const subtitleResult = await downloadTrackSubtitleResource(
      item,
      trackDownload,
      subtitleResourceId,
    );

    if (
      subtitleResult.outcome === "cancelled" ||
      appState.trackDownloadCancelled
    ) {
      setTrackResourceProgress(subtitleResourceId, "pending", 0);

      return true;
    }

    setTrackResourceProgress(
      subtitleResourceId,
      subtitleResult.saved ? "completed" : "skipped",
      100,
    );

    if (subtitleResult.saved) {
      activity.downloadedAny = true;
    }

    return false;
  }

  async function downloadNonVideoDocuments(
    item: TrackTopicDownload,
    mode: TrackDownloadMode,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
    activity: NonvideoTopicActivity,
  ): Promise<boolean> {
    if (
      mode === "videos" ||
      countTopicCompanionDocuments(item.documents) === 0
    ) {
      return false;
    }

    activity.hadContent = true;

    const documentsResult = await runDocumentsDownloadPhase(
      item,
      true,
      downloadedDocumentsByKey,
    );

    if (
      documentsResult.outcome === "cancelled" ||
      appState.trackDownloadCancelled
    ) {
      return true;
    }

    if (documentsResult.savedCount > 0) {
      activity.downloadedAny = true;
    }

    if (documentsResult.failedDocuments?.length) {
      activity.failedResources.push(...documentsResult.failedDocuments);
    }

    return false;
  }

  async function runNonVideoTrackTopic(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    mode: TrackDownloadMode,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
  ): Promise<TrackTopicAttempt> {
    appState.trackFolderSegments = item.folderPath || [];
    appState.sourceTabId = trackDownload.sourceTabId ?? null;
    appState.sourcePageUrl = item.sourceUrl || "";

    if (!trackDownload.title) {
      elements.videoTitle.textContent = item.title || "Companion documents";
      elements.sourceHost.textContent = "Track topic";
    }

    elements.formatNote.textContent =
      "Subtitles, Markdown, images, PDFs, diagrams, and slides";

    elements.subtitleNote.hidden = true;
    elements.subtitleNote.textContent = "";

    const activity: NonvideoTopicActivity = {
      hadContent: false,
      downloadedAny: false,
      failedResources: [],
    };

    const subtitlesCancelled = await downloadNonVideoSubtitles(
      item,
      trackDownload,
      mode,
      activity,
    );

    if (subtitlesCancelled) {
      return Object.freeze({ status: "cancelled" });
    }

    const documentsCancelled = await downloadNonVideoDocuments(
      item,
      mode,
      downloadedDocumentsByKey,
      activity,
    );

    if (documentsCancelled) {
      return Object.freeze({ status: "cancelled" });
    }

    if (activity.failedResources.length > 0) {
      return missingResourcesFailureAttempt(activity.failedResources);
    }

    await recordCompletedTrackTopic(item);

    return Object.freeze({
      status: "completed",
      skippedExisting: activity.hadContent && !activity.downloadedAny,
    });
  }

  return Object.freeze({
    runDocumentsDownloadPhase,
    runNonVideoTrackTopic,
  });
}
