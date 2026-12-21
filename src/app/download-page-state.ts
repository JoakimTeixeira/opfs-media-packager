import type {
  ActiveDownloadJob,
  DownloadPageState,
} from "./download-page-model.ts";
import type { TrackTopicDownload } from "./track-download-types.ts";
import { downloadControlState } from "../lib/downloads/download-control-state.ts";
import {
  outputFormatOrDefault,
  trackQualityPreferenceFromLabel,
} from "../lib/downloads/download-preferences.ts";
import { clampConcurrency } from "../lib/downloads/segments.ts";
import { inferStatusTone, type StatusTone } from "./status-tone.ts";

interface DownloadPageStateDependencies {
  readonly appState: DownloadPageState;
  readonly elements: {
    readonly downloadCard: HTMLElement;
    readonly statusPanel: HTMLElement;
    readonly message: HTMLElement;
    readonly details: HTMLElement;
    readonly analyzeButton: HTMLButtonElement;
    readonly downloadButton: HTMLButtonElement;
    readonly downloadLabel: HTMLElement;
    readonly qualitySelect: HTMLSelectElement;
    readonly filename: HTMLInputElement;
    readonly concurrency: HTMLSelectElement;
    readonly container: HTMLSelectElement;
    readonly downloadSubfolderInput: HTMLInputElement;
    readonly saveDownloadSubfolderButton: HTMLButtonElement;
    readonly cancelButton: HTMLButtonElement;
    readonly skipVideoButton: HTMLButtonElement;
    readonly formatNote: HTMLElement;
    readonly manifestUrl: HTMLInputElement;
  };
  readonly getTrackDownloadId: () => string | null;
  readonly isTopicAlreadyCompleted: (
    topic: TrackTopicDownload,
    completedIndices: ReadonlySet<number>,
  ) => boolean;
}

export function createDownloadPageStateService({
  appState,
  elements,
  getTrackDownloadId,
  isTopicAlreadyCompleted,
}: DownloadPageStateDependencies) {
  const runStateKey = "lastDownloadRun";

  function hasResumableTrackPlan(): boolean {
    return Boolean(
      appState.activeTrackDownload?.topics?.some(
        (topic) =>
          !isTopicAlreadyCompleted(topic, appState.trackCompletedIndices),
      ),
    );
  }

  function updateDownloadButtonLabel(): void {
    elements.downloadLabel.textContent =
      hasResumableTrackPlan() && !appState.trackRunActive
        ? "Resume track"
        : "Download";
  }

  function syncTrackPreferencesFromControls(): void {
    const active = appState.activeTrackDownload;

    if (!active) {
      return;
    }

    const outputFormat = outputFormatOrDefault(elements.container.value);

    const segmentConcurrency = clampConcurrency(
      Number(elements.concurrency.value),
    );

    const selectedQuality =
      appState.manifestAnalysis?.qualityOptions[
        Number(elements.qualitySelect.value)
      ];

    const preferredQualityLabel =
      selectedQuality?.label || active.preferredQualityLabel;

    const extractedQuality = selectedQuality?.label
      ? trackQualityPreferenceFromLabel(selectedQuality.label)
      : "";

    const trackQualityPreference =
      extractedQuality || active.trackQualityPreference;

    appState.activeTrackDownload = {
      ...active,
      outputFormat,
      segmentConcurrency,
      ...(trackQualityPreference ? { trackQualityPreference } : {}),
      ...(preferredQualityLabel ? { preferredQualityLabel } : {}),
    };

    const trackDownloadId = getTrackDownloadId();

    if (!trackDownloadId) {
      return;
    }

    chrome.runtime
      .sendMessage({
        type: "update-track-download-preferences",
        trackDownloadId,
        outputFormat,
        segmentConcurrency,
        ...(trackQualityPreference ? { trackQualityPreference } : {}),
        ...(preferredQualityLabel ? { preferredQualityLabel } : {}),
      })
      .catch(() => {});
  }

  function setStatus(
    nextMessage: string,
    nextDetails = "",
    tone?: StatusTone,
  ): void {
    elements.message.textContent = nextMessage;
    elements.details.textContent = nextDetails;
    elements.statusPanel.dataset.tone = tone ?? inferStatusTone(nextMessage);
  }

  function persistRun(update: Partial<ActiveDownloadJob>): void {
    if (!appState.activeDownloadJob) {
      return;
    }

    appState.activeDownloadJob = Object.freeze({
      ...appState.activeDownloadJob,
      ...update,
      updatedAt: Date.now(),
    });

    chrome.storage.session
      .set({ [runStateKey]: appState.activeDownloadJob })
      .catch(() => {});
  }

  function setBusy(busy: boolean, downloadActive = false): void {
    const effectiveBusy = busy || appState.trackRunActive;
    const effectiveDownloadActive = downloadActive || appState.trackRunActive;

    const state = downloadControlState({
      busy: effectiveBusy,
      hasManifest: Boolean(appState.manifestAnalysis),
      downloadActive: effectiveDownloadActive,
      canResumeTrack: hasResumableTrackPlan(),
    });

    elements.analyzeButton.disabled = state.analyzeDisabled;
    elements.downloadButton.disabled = state.downloadDisabled;
    elements.qualitySelect.disabled = state.qualityDisabled;
    elements.filename.disabled = state.filenameDisabled;
    elements.concurrency.disabled = state.concurrencyDisabled;
    elements.container.disabled = state.outputDisabled;
    elements.downloadSubfolderInput.disabled = state.subfolderDisabled;
    elements.saveDownloadSubfolderButton.disabled = state.saveSubfolderDisabled;
    elements.cancelButton.hidden = state.cancelHidden;

    elements.skipVideoButton.hidden = !(
      busy &&
      appState.trackRunActive &&
      appState.trackVideoActive
    );

    elements.downloadCard.dataset.trackRunning = String(
      appState.trackRunActive,
    );

    elements.downloadCard.dataset.trackComplete = String(
      !appState.trackRunActive &&
        !hasResumableTrackPlan() &&
        elements.downloadCard.dataset.mode === "track",
    );

    updateDownloadButtonLabel();
  }

  function updateOutputNote(): void {
    elements.formatNote.textContent =
      elements.container.value === "mkv"
        ? "MKV file with the selected subtitle inside"
        : "MP4 file with a matching separate subtitle file";
  }

  return Object.freeze({
    hasResumableTrackPlan,
    updateDownloadButtonLabel,
    syncTrackPreferencesFromControls,
    setStatus,
    persistRun,
    setBusy,
    updateOutputNote,
  });
}
