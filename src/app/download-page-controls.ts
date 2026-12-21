import type { MasterManifestAnalysis } from "../hls-parser.ts";
import type { TrackDownloadPlan } from "./track-download-types.ts";
import {
  DEFAULT_OUTPUT_FORMAT,
  outputFormatOrDefault,
} from "../lib/downloads/download-preferences.ts";
import {
  DEFAULT_SEGMENT_CONCURRENCY,
  clampConcurrency,
} from "../lib/downloads/segments.ts";
import { mediaFilename } from "../lib/shared/filename.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";

import type { ActiveDownloadJob } from "./download-page-model.ts";

const SAVE_DOWNLOAD_SETTINGS_ERROR_TITLE = "Could not save download settings";

interface DownloadPageControlsState {
  manifestAnalysis: MasterManifestAnalysis | null;
  controller: AbortController | null;
  activeTrackDownload: TrackDownloadPlan | null;
  trackCompletedIndices: Set<number>;
  userSelectedQualityForUrl: string;
  selectedQualityManifestUrl: string | null;
  trackRunActive: boolean;
  trackVideoActive: boolean;
  trackVideoSkipped: boolean;
  trackDownloadCancelled: boolean;
  selectedSubtitleTrack: KnownSubtitleTrack | null;
}

interface DownloadPageControlsElements {
  readonly analyzeButton: HTMLButtonElement;
  readonly downloadButton: HTMLButtonElement;
  readonly cancelButton: HTMLButtonElement;
  readonly skipVideoButton: HTMLButtonElement;
  readonly saveDownloadSubfolderButton: HTMLButtonElement;
  readonly copyManifestButton: HTMLButtonElement;
  readonly manifestUrl: HTMLInputElement;
  readonly qualitySelect: HTMLSelectElement;
  readonly concurrency: HTMLSelectElement;
  readonly container: HTMLSelectElement;
  readonly filename: HTMLInputElement;
  readonly subtitleNote: HTMLElement;
}

interface DownloadPageControlsDependencies {
  readonly appState: DownloadPageControlsState;
  readonly elements: DownloadPageControlsElements;
  readonly analyze: () => Promise<void>;
  readonly runTrackDownloads: (plan: TrackDownloadPlan) => Promise<void>;
  readonly startDownload: () => Promise<"completed" | "cancelled">;
  readonly hasResumableTrackPlan: () => boolean;
  readonly syncTrackPreferencesFromControls: () => void;
  readonly updateDownloadButtonLabel: () => void;
  readonly setStatus: (message: string, details?: string) => void;
  readonly setFailure: (title: string, error: unknown) => void;
  readonly saveDownloadSubfolder: () => Promise<void>;
  readonly copyManifestUrl: () => Promise<void>;
  readonly updateOutputNote: () => void;
}

export function createDownloadPageControls({
  appState,
  elements,
  analyze,
  runTrackDownloads,
  startDownload,
  hasResumableTrackPlan,
  syncTrackPreferencesFromControls,
  updateDownloadButtonLabel,
  setStatus,
  setFailure,
  saveDownloadSubfolder,
  copyManifestUrl,
  updateOutputNote,
}: DownloadPageControlsDependencies): Promise<void> {
  elements.analyzeButton.addEventListener("click", () => {
    analyze().catch((error: Error) =>
      setFailure("Could not analyze manifest", error),
    );
  });

  elements.downloadButton.addEventListener("click", () => {
    if (
      hasResumableTrackPlan() &&
      appState.activeTrackDownload &&
      !appState.trackRunActive
    ) {
      syncTrackPreferencesFromControls();

      runTrackDownloads(appState.activeTrackDownload).catch((error: Error) =>
        setFailure("Track download failed", error),
      );

      return;
    }

    startDownload().catch((error: Error) =>
      setFailure("Download failed", error),
    );
  });

  elements.cancelButton.addEventListener("click", () => {
    appState.trackDownloadCancelled = true;
    appState.controller?.abort();
  });

  elements.skipVideoButton.addEventListener("click", () => {
    if (!appState.trackRunActive || !appState.trackVideoActive) {
      return;
    }

    appState.trackVideoSkipped = true;
    elements.skipVideoButton.disabled = true;
    elements.skipVideoButton.textContent = "Skipping video…";

    setStatus(
      "Skipping current video…",
      "The next Track resource will continue after this video stops.",
    );

    appState.controller?.abort();
  });

  elements.saveDownloadSubfolderButton.addEventListener("click", () => {
    saveDownloadSubfolder().catch((error: Error) =>
      setFailure("Could not save download subfolder", error),
    );
  });

  elements.copyManifestButton.addEventListener("click", () => {
    copyManifestUrl().catch((error: Error) =>
      setFailure("Could not copy manifest link", error),
    );
  });

  elements.manifestUrl.addEventListener("input", () => {
    appState.manifestAnalysis = null;
    appState.activeTrackDownload = null;
    appState.trackCompletedIndices = new Set<number>();
    appState.userSelectedQualityForUrl = "";
    elements.qualitySelect.disabled = true;

    elements.qualitySelect.replaceChildren(
      new Option("Analyze the manifest first"),
    );

    elements.downloadButton.disabled = true;
    updateDownloadButtonLabel();
  });

  elements.concurrency.addEventListener("change", () => {
    chrome.storage.local
      .set({
        segmentConcurrency: Number(elements.concurrency.value),
      })
      .catch((error: unknown) =>
        setFailure(SAVE_DOWNLOAD_SETTINGS_ERROR_TITLE, error),
      );

    syncTrackPreferencesFromControls();
  });

  elements.container.addEventListener("change", () => {
    const nextFormat = outputFormatOrDefault(elements.container.value);

    elements.filename.value = mediaFilename(
      elements.filename.value,
      nextFormat,
    );

    chrome.storage.local
      .set({ preferredOutput: elements.container.value })
      .catch((error: unknown) =>
        setFailure(SAVE_DOWNLOAD_SETTINGS_ERROR_TITLE, error),
      );

    updateOutputNote();

    if (appState.selectedSubtitleTrack) {
      elements.subtitleNote.hidden = false;
      elements.subtitleNote.textContent = `${appState.selectedSubtitleTrack.language} is ${nextFormat === "mkv" ? "embedded in the MKV" : "saved as a matching VTT file"}.`;
    }

    syncTrackPreferencesFromControls();
  });

  elements.qualitySelect.addEventListener("change", () => {
    const selected =
      appState.manifestAnalysis?.qualityOptions[
        Number(elements.qualitySelect.value)
      ];

    if (!selected) {
      return;
    }

    appState.selectedQualityManifestUrl = selected.uri;
    appState.userSelectedQualityForUrl = elements.manifestUrl.value.trim();

    chrome.storage.local
      .set({ preferredQualityLabel: selected.label })
      .catch((error: unknown) =>
        setFailure(SAVE_DOWNLOAD_SETTINGS_ERROR_TITLE, error),
      );

    syncTrackPreferencesFromControls();
  });

  const preferencesReady = chrome.storage.local
    .get({
      segmentConcurrency: DEFAULT_SEGMENT_CONCURRENCY,
      preferredOutput: DEFAULT_OUTPUT_FORMAT,
    })
    .then(({ segmentConcurrency, preferredOutput }) => {
      elements.concurrency.value = String(
        clampConcurrency(Number(segmentConcurrency)),
      );

      elements.container.value = outputFormatOrDefault(preferredOutput);
      updateOutputNote();
    });

  globalThis.addEventListener("error", (event) =>
    setFailure("Something interrupted this page", event.error || event.message),
  );

  globalThis.addEventListener("unhandledrejection", (event) =>
    setFailure("Something interrupted this download", event.reason),
  );

  chrome.storage.session
    .get("lastDownloadRun")
    .then((stored) => {
      if (appState.trackRunActive || appState.activeTrackDownload) {
        return;
      }

      const previous = stored.lastDownloadRun as ActiveDownloadJob | undefined;

      if (previous?.state === "running" || previous?.state === "interrupted") {
        setStatus(
          "Previous download was interrupted",
          `${previous.filename || "Video"} stopped after ${previous.completedSegments || 0} of ${previous.totalSegments || "?"} segments. Start it again from the video page.`,
        );
      }
    })
    .catch((error: unknown) =>
      setFailure("Could not check the previous download", error),
    );

  return preferencesReady;
}
