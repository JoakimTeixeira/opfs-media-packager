import type {
  SavedTopicVideoArtifact,
  TrackDownloadPlan,
  TrackTopicAttempt,
  TrackTopicDownload,
  TopicResourceDownloadOptions,
} from "./track-download-types.ts";
import type { TrackDownloadMode } from "../lib/downloads/download-preferences.ts";
import type {
  TrackResourceKind,
  TrackResourceStatus,
} from "../lib/downloads/track-resources.ts";
import {
  type countTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { subtitleFilename, videoFilename } from "../lib/shared/filename.ts";
import type { DownloadedDocumentRecord } from "./document-types.ts";
import { isAbortError } from "../download-display.ts";

interface NonvideoTopicDownloadState {
  trackDownloadCancelled: boolean;
  trackFolderSegments: readonly string[];
  sourceTabId: number | null;
  sourcePageUrl: string;
  currentTrackTopicOrder: number;
  currentTrackResourceId: string | null;
  controller: AbortController | null;
}

type DocumentDownloadOptions = TopicResourceDownloadOptions;

interface NonvideoTopicDownloadDependencies {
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
  readonly setTrackResourceProgress: (
    resourceId: string | null,
    status: TrackResourceStatus,
    percentage: number,
  ) => void;
  readonly setBusy: (busy: boolean, downloadActive?: boolean) => void;
  readonly withDownloadTabKeepAlive: <T>(
    operation: () => Promise<T>,
  ) => Promise<T>;
  readonly setStatus: (message: string, details?: string) => void;
  readonly currentDownloadSubfolder: () => string;
  readonly isAlreadyDownloadedFile: (filename: string) => boolean;
  readonly subtitleText: (
    track: NonNullable<TrackTopicDownload["subtitles"]>[number],
    signal: AbortSignal,
  ) => Promise<string>;
  readonly saveBrowserDownload: (
    contents: Blob | Uint8Array | string,
    outputName: string,
    type: string,
    signal?: AbortSignal,
  ) => Promise<string>;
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

export function createNonvideoTopicDownloadService({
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
  downloadTopicCompanionDocuments,
  recordCompletedTrackTopic,
}: NonvideoTopicDownloadDependencies) {
  async function runDocumentsDownloadPhase(
    item: TrackTopicDownload,
    documentsOnly: boolean,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
    savedVideos: readonly SavedTopicVideoArtifact[] = [],
  ): Promise<{
    readonly outcome: "completed" | "cancelled";
    readonly savedCount: number;
  }> {
    const controller = new AbortController();

    appState.controller = controller;
    setBusy(true, true);

    return withDownloadTabKeepAlive(async () => {
      try {
        const topicTitle = item.title || "Topic";

        if (documentsOnly) {
          const totalSteps = Math.max(
            countTopicCompanionDocuments(item.documents),
            1,
          );

          setStatus("Downloading companion documents…", topicTitle);
          elements.progress.max = totalSteps;
          elements.progress.value = 0;
        }

        const savedCount = await downloadTopicCompanionDocuments(
          topicTitle,
          item.documents,
          controller.signal,
          {
            topicOrder: appState.currentTrackTopicOrder,
            resourceIdFor: (kind, ordinal) =>
              trackResourceId(appState.currentTrackTopicOrder, kind, ordinal),
            onResourceState: setTrackResourceProgress,
            downloadedDocumentsByKey,
            currentFolderPath: item.folderPath || [],
            savedVideos,
            extraVideoSources: (item.extraVideos ?? []).map(
              (extra) => extra.sourceUrl,
            ),
            ...(documentsOnly
              ? {
                  onStepDone: () => {
                    elements.progress.value = Math.min(
                      elements.progress.value + 1,
                      elements.progress.max,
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
          elements.progress.value = elements.progress.max;

          setStatus(
            savedCount > 0
              ? "Companion documents finished"
              : "Companion documents already present",
            savedCount > 0
              ? `${savedCount} ${savedCount === 1 ? "file" : "files"} saved to Downloads / ${currentDownloadSubfolder()}.`
              : `All companion documents already exist in Downloads / ${currentDownloadSubfolder()}.`,
          );
        }

        return { outcome: "completed", savedCount };
      } catch (error) {
        if (appState.trackDownloadCancelled || isAbortError(error)) {
          setStatus(
            "Download cancelled",
            "Remaining companion documents were skipped.",
          );

          return { outcome: "cancelled", savedCount: 0 };
        }

        throw error;
      } finally {
        appState.controller = null;
        setBusy(false);
      }
    });
  }

  async function downloadStandaloneTrackSubtitle(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
  ): Promise<{
    readonly outcome: "completed" | "cancelled";
    readonly saved: boolean;
  }> {
    if (trackDownload.subtitleDownloadPreference === "none") {
      return { outcome: "completed", saved: false };
    }

    const track = item.subtitles?.[0];

    if (!track?.url) {
      return { outcome: "completed", saved: false };
    }

    const topicTitle = item.title || "video";
    const targetName = subtitleFilename(videoFilename(topicTitle), track.url);

    if (isAlreadyDownloadedFile(targetName)) {
      return { outcome: "completed", saved: false };
    }

    const controller = new AbortController();

    appState.controller = controller;
    setBusy(true, true);

    return withDownloadTabKeepAlive(async () => {
      try {
        setStatus(
          "Downloading subtitle…",
          `${topicTitle} (${track.language || "Subtitle"})`,
        );

        const text = await subtitleText(track, controller.signal);

        if (appState.trackDownloadCancelled || controller.signal.aborted) {
          return { outcome: "cancelled", saved: false };
        }

        await saveBrowserDownload(text, targetName, "text/vtt;charset=utf-8");

        setStatus(
          "Subtitle finished",
          `${targetName} saved to Downloads / ${currentDownloadSubfolder()}.`,
        );

        return { outcome: "completed", saved: true };
      } catch (error) {
        if (appState.trackDownloadCancelled || isAbortError(error)) {
          setStatus(
            "Download cancelled",
            "Remaining track topics were skipped.",
          );

          return { outcome: "cancelled", saved: false };
        }

        throw error;
      } finally {
        appState.controller = null;
        setBusy(false);
      }
    });
  }

  async function downloadTrackSubtitleResource(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    resourceId: string | null,
  ): Promise<Awaited<ReturnType<typeof downloadStandaloneTrackSubtitle>>> {
    appState.currentTrackResourceId = resourceId;
    setTrackResourceProgress(resourceId, "downloading", 0);

    try {
      return await downloadStandaloneTrackSubtitle(item, trackDownload);
    } catch (error) {
      setTrackResourceProgress(
        resourceId,
        isAbortError(error) ? "pending" : "failed",
        0,
      );

      throw error;
    } finally {
      appState.currentTrackResourceId = null;
    }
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
    elements.videoTitle.textContent = item.title || "Companion documents";
    elements.sourceHost.textContent = "Track topic";

    elements.formatNote.textContent =
      "Subtitles, Markdown, images, PDFs, diagrams, and slides";

    elements.subtitleNote.hidden = true;
    elements.subtitleNote.textContent = "";

    const activity = { hadContent: false, downloadedAny: false };

    if (
      mode !== "documents" &&
      item.subtitles?.length &&
      trackDownload.subtitleDownloadPreference !== "none"
    ) {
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

        return Object.freeze({ status: "cancelled" });
      }

      setTrackResourceProgress(
        subtitleResourceId,
        subtitleResult.saved ? "completed" : "skipped",
        100,
      );

      if (subtitleResult.saved) {
        activity.downloadedAny = true;
      }
    }

    if (mode !== "videos" && countTopicCompanionDocuments(item.documents) > 0) {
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
        return Object.freeze({ status: "cancelled" });
      }

      if (documentsResult.savedCount > 0) {
        activity.downloadedAny = true;
      }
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
