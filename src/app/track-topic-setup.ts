import type {
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";
import {
  DEFAULT_DOWNLOAD_PREFERENCES,
  outputFormatOrDefault,
} from "../lib/downloads/download-preferences.ts";
import {
  DEFAULT_SEGMENT_CONCURRENCY,
  clampConcurrency,
} from "../lib/downloads/segments.ts";
import { mediaFilename } from "../lib/shared/filename.ts";
import type { MasterManifestAnalysis } from "../hls-parser.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import { preferredTopicQuality } from "./track-download-rules.ts";
import { externalString } from "../lib/security/external-values.ts";

function subtitleNoteText(
  subtitleTrack: KnownSubtitleTrack | null,
  outputFormat: string,
): string {
  if (!subtitleTrack) {
    return "";
  }

  const subtitleDelivery =
    outputFormat === "mkv"
      ? "embedded in the MKV"
      : "saved as a matching VTT file";

  return `${subtitleTrack.language} is ${subtitleDelivery}.`;
}

interface TrackTopicSetupState {
  selectedQualityManifestUrl: string | null;
  userSelectedQualityForUrl: string;
  selectedSubtitleTrack: KnownSubtitleTrack | null;
  sourceTabId: number | null;
  sourcePageUrl: string;
  trackFolderSegments: readonly string[];
  trackCompletedIndices: Set<number>;
  activeTrackDownload: TrackDownloadPlan | null;
  manifestAnalysis: MasterManifestAnalysis | null;
}

interface TrackTopicSetupDependencies {
  readonly appState: TrackTopicSetupState;
  readonly controls: {
    readonly videoTitle: HTMLElement;
    readonly sourceHost: HTMLElement;
    readonly container: HTMLSelectElement;
    readonly concurrency: HTMLSelectElement;
    readonly filename: HTMLInputElement;
    readonly manifestUrl: HTMLInputElement;
    readonly subtitleNote: HTMLElement;
    readonly qualitySelect: HTMLSelectElement;
  };
  readonly getTrackDownloadId: () => string | null;
  readonly applyQualityChoices: (analysis: MasterManifestAnalysis) => void;
  readonly suppliedQualityChoices: (
    choices: NonNullable<TrackTopicDownload["qualityOptions"]>,
  ) => MasterManifestAnalysis;
  readonly analyze: () => Promise<void>;
  readonly updateOutputNote: () => void;
}

export function createTrackTopicSetupService({
  appState,
  controls,
  getTrackDownloadId,
  applyQualityChoices,
  suppliedQualityChoices,
  analyze,
  updateOutputNote,
}: TrackTopicSetupDependencies) {
  async function updateTopicQualitySelection(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
  ): Promise<void> {
    const {
      preferredQualityLabel = "",
      renditionPreference: legacyRenditionPreference = "",
      qualityPreference: legacyQualityPreference = "",
    } = await chrome.storage.local.get({
      preferredQualityLabel: "",
      renditionPreference: "",
      qualityPreference: "",
    });

    const topicSourceUrl = item.url || "";

    const keepManualSelection =
      Boolean(topicSourceUrl) &&
      appState.userSelectedQualityForUrl === topicSourceUrl &&
      Boolean(appState.selectedQualityManifestUrl) &&
      Boolean(
        item.qualityOptions?.some(
          (option) => option.url === appState.selectedQualityManifestUrl,
        ),
      );

    if (keepManualSelection) {
      return;
    }

    const qualityOption = preferredTopicQuality(
      item,
      trackDownload.preferredQualityLabel ||
        externalString(preferredQualityLabel) ||
        externalString(legacyRenditionPreference) ||
        externalString(legacyQualityPreference),
      trackDownload.trackQualityPreference,
    );

    appState.selectedQualityManifestUrl = qualityOption?.url || topicSourceUrl;
    appState.userSelectedQualityForUrl = "";
  }

  function configureTopicControls(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
    outputFormat: ReturnType<typeof outputFormatOrDefault>,
  ): void {
    appState.selectedSubtitleTrack =
      trackDownload.subtitleDownloadPreference === "none"
        ? null
        : item.subtitles?.[0] || null;

    appState.sourceTabId = trackDownload.sourceTabId ?? null;
    appState.sourcePageUrl = item.sourceUrl || "";
    appState.trackFolderSegments = item.folderPath || [];

    if (!trackDownload.title) {
      controls.videoTitle.textContent = item.title || "Video topic";
      controls.sourceHost.textContent = "Track topic";
    }

    controls.container.value = outputFormat;

    controls.concurrency.value = String(
      clampConcurrency(
        Number(trackDownload.segmentConcurrency || DEFAULT_SEGMENT_CONCURRENCY),
      ),
    );

    controls.filename.value = mediaFilename(
      item.title || "video",
      outputFormat,
    );

    controls.manifestUrl.value = item.url || "";
    controls.subtitleNote.hidden = !appState.selectedSubtitleTrack;

    controls.subtitleNote.textContent = subtitleNoteText(
      appState.selectedSubtitleTrack,
      outputFormat,
    );
  }

  async function prepareTrackTopic(
    item: TrackTopicDownload,
    trackDownload: TrackDownloadPlan,
  ): Promise<void> {
    const outputFormat = outputFormatOrDefault(
      trackDownload.outputFormat || DEFAULT_DOWNLOAD_PREFERENCES.outputFormat,
    );

    await updateTopicQualitySelection(item, trackDownload);
    configureTopicControls(item, trackDownload, outputFormat);

    updateOutputNote();

    await chrome.runtime
      .sendMessage({
        type: "authorize-download-media",
        url: appState.selectedQualityManifestUrl || item.url || "",
        sourceUrl: appState.sourcePageUrl,
      })
      .catch(() => {});

    if (item.qualityOptions?.length) {
      applyQualityChoices(suppliedQualityChoices(item.qualityOptions));

      return;
    }

    await analyze();
  }

  async function recordCompletedTrackTopic(
    item: TrackTopicDownload,
  ): Promise<void> {
    if (typeof item.topicIndex !== "number") {
      return;
    }

    appState.trackCompletedIndices.add(item.topicIndex);

    if (appState.activeTrackDownload) {
      appState.activeTrackDownload = {
        ...appState.activeTrackDownload,
        completedTopicIndices: [...appState.trackCompletedIndices],
      };
    }

    const trackDownloadId = getTrackDownloadId();

    if (!trackDownloadId) {
      return;
    }

    await chrome.runtime
      .sendMessage({
        type: "complete-track-download-topic",
        trackDownloadId,
        topicIndex: item.topicIndex,
      })
      .catch(() => {});
  }

  return Object.freeze({ prepareTrackTopic, recordCompletedTrackTopic });
}
