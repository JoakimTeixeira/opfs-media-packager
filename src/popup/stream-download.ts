import {
  segmentConcurrencyOrDefault,
  trackDownloadModeOrDefault,
  type TrackDownloadMode,
} from "../lib/downloads/download-preferences.ts";
import { sendOpenDownload } from "./download.ts";
import { type subtitleChoices } from "./stream-options.ts";
import type {
  DetectedStream,
  PopupRenderContext,
  PopupState,
} from "./types.ts";

interface StreamDownloadControls {
  readonly button: HTMLButtonElement;
  readonly downloadMode: HTMLSelectElement | null;
  readonly quality: HTMLSelectElement;
  readonly subtitle: HTMLSelectElement;
  readonly output: HTMLSelectElement;
  readonly concurrency: HTMLSelectElement;
}

function selectedStreamDownloadMode(
  control: HTMLSelectElement | null,
): TrackDownloadMode {
  if (!control) {
    return "all";
  }

  return trackDownloadModeOrDefault(control.value);
}

interface StreamDownloadClickInput {
  readonly stream: DetectedStream;
  readonly state: PopupState;
  readonly context: PopupRenderContext;
  readonly documentsCount: number;
  readonly qualityOptions: readonly NonNullable<
    DetectedStream["qualityOptions"]
  >[number][];
  readonly subtitles: ReturnType<typeof subtitleChoices>;
  readonly controls: StreamDownloadControls;
}

interface StreamDownloadPreferencesInput {
  readonly downloadMode: HTMLSelectElement | null;
  readonly selectedMode: TrackDownloadMode;
  readonly qualityOption:
    NonNullable<DetectedStream["qualityOptions"]>[number] | null;
  readonly selectedConcurrency: number;
  readonly outputFormat: string;
}

export async function handleStreamDownloadClick({
  stream,
  state,
  context,
  documentsCount,
  qualityOptions,
  subtitles,
  controls,
}: StreamDownloadClickInput): Promise<void> {
  const { button, downloadMode, quality, subtitle, output, concurrency } =
    controls;

  const selectedMode = selectedStreamDownloadMode(downloadMode);
  const qualityOption = qualityOptions[Number(quality.value)] || null;

  if (selectedMode !== "documents" && !qualityOption) {
    return;
  }

  button.disabled = true;

  const track = selectStreamSubtitle(selectedMode, subtitles, subtitle.value);

  const selectedConcurrency = segmentConcurrencyOrDefault(
    Number(concurrency.value),
  );

  await saveStreamDownloadPreferences({
    downloadMode,
    selectedMode,
    qualityOption,
    selectedConcurrency,
    outputFormat: output.value,
  });

  await sendOpenDownload(
    createStreamDownloadRequest({
      stream,
      state,
      context,
      documentsCount,
      qualityOptions,
      selectedMode,
      qualityOption,
      track,
      selectedConcurrency,
      outputFormat: output.value,
    }),
    button,
    "Could not open the download. Refresh the video page and try again.",
    context.announce,
  );
}

function selectStreamSubtitle(
  mode: TrackDownloadMode,
  subtitles: ReturnType<typeof subtitleChoices>,
  selectedUrl: string,
) {
  if (mode === "documents") {
    return null;
  }

  return subtitles.find((item) => item.url === selectedUrl) || null;
}

async function saveStreamDownloadPreferences({
  downloadMode,
  selectedMode,
  qualityOption,
  selectedConcurrency,
  outputFormat,
}: StreamDownloadPreferencesInput): Promise<void> {
  const preferences: Record<string, unknown> = {};

  if (downloadMode) {
    preferences.trackDownloadMode = selectedMode;
  }

  if (selectedMode !== "documents" && qualityOption) {
    preferences.preferredOutput = outputFormat;
    preferences.preferredQualityLabel = qualityOption.label;
    preferences.segmentConcurrency = selectedConcurrency;
  }

  await chrome.storage.local.set(preferences);
}

interface CreateStreamDownloadRequestOptions {
  readonly stream: DetectedStream;
  readonly state: PopupState;
  readonly context: PopupRenderContext;
  readonly documentsCount: number;
  readonly qualityOptions: readonly NonNullable<
    DetectedStream["qualityOptions"]
  >[number][];
  readonly selectedMode: TrackDownloadMode;
  readonly qualityOption:
    NonNullable<DetectedStream["qualityOptions"]>[number] | null;
  readonly track: ReturnType<typeof subtitleChoices>[number] | null;
  readonly selectedConcurrency: number;
  readonly outputFormat: string;
}

function createStreamDownloadRequest({
  stream,
  state,
  context,
  documentsCount,
  qualityOptions,
  selectedMode,
  qualityOption,
  track,
  selectedConcurrency,
  outputFormat,
}: CreateStreamDownloadRequestOptions) {
  const isDocumentsOnly = selectedMode === "documents";
  const qualityUrl = isDocumentsOnly ? "" : qualityOption?.url || "";

  const request = {
    url: qualityUrl,
    title: stream.title,
    sourceUrl:
      state.pageUrl || context.initialPageUrl || stream.sourceUrl || "",
    sourceTabId: context.tabId,
    selectedQualityUrl: qualityUrl,
    selectedLabel: isDocumentsOnly ? "" : qualityOption?.label || "",
    qualityOptions: isDocumentsOnly ? [] : qualityOptions,
    subtitle: track,
    downloadMode: selectedMode,
    segmentConcurrency: selectedConcurrency,
    outputFormat,
    autoStart: true,
  };

  if (selectedMode !== "videos" && documentsCount > 0) {
    return { ...request, documents: state.documents };
  }

  return request;
}
