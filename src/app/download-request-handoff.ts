import type { TrackDownloadPlan } from "./track-download-types.ts";
import type { DownloadedDocumentRecord } from "./document-types.ts";
import type { HandoffDownloadRequest } from "./download-page-model.ts";
import {
  createTrackResourcePlan,
  type TrackResourceStatus,
} from "../lib/downloads/track-resources.ts";
import {
  DEFAULT_OUTPUT_FORMAT,
  outputFormatOrDefault,
  trackDownloadModeOrDefault,
  type TrackDownloadMode,
} from "../lib/downloads/download-preferences.ts";
import { clampConcurrency } from "../lib/downloads/segments.ts";
import { mediaFilename } from "../lib/shared/filename.ts";
import {
  countTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import type { MasterManifestAnalysis } from "../hls-parser.ts";

interface DownloadRequestHandoffState {
  activeTrackDownload: TrackDownloadPlan | null;
  trackCompletedIndices: Set<number>;
  trackDownloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>;
  sourceTabId: number | null;
  sourcePageUrl: string;
  selectedQualityManifestUrl: string | null;
  selectedSubtitleTrack: KnownSubtitleTrack | null;
  singleDownloadDocuments: TopicCompanionDocuments | null;
  autoStart: boolean;
}

interface DownloadRequestHandoffDependencies {
  readonly appState: DownloadRequestHandoffState;
  readonly elements: {
    readonly downloadCard?: HTMLElement;
    readonly videoTitle: HTMLElement;
    readonly sourceHost: HTMLElement;
    readonly container: HTMLSelectElement;
    readonly concurrency: HTMLSelectElement;
    readonly filename: HTMLInputElement;
    readonly subtitleNote: HTMLElement;
    readonly manifestUrl: HTMLInputElement;
    readonly trackDownloadNote: HTMLElement;
  };
  readonly downloadRequestId: string | null;
  readonly trackDownloadId: string | null;
  readonly preferencesReady: Promise<void>;
  readonly downloadSubfolderReady: Promise<void>;
  readonly runSingleDocumentsHandoff: (
    request: HandoffDownloadRequest,
  ) => Promise<void>;
  readonly analyze: () => Promise<void>;
  readonly applyQualityChoices: (analysis: MasterManifestAnalysis) => void;
  readonly suppliedQualityChoices: (
    choices: NonNullable<HandoffDownloadRequest["qualityOptions"]>,
  ) => MasterManifestAnalysis;
  readonly startDownload: () => Promise<"completed" | "cancelled">;
  readonly runTrackDownloads: (plan: TrackDownloadPlan) => Promise<void>;
  readonly renderTrackResourceProgress: (
    resources: ReturnType<typeof createTrackResourcePlan>,
  ) => void;
  readonly setTrackResourceProgress: (
    resourceId: string | null,
    status: TrackResourceStatus,
    percentage: number,
  ) => void;
  readonly setStatus: (message: string, details?: string) => void;
  readonly setFailure: (title: string, error: unknown) => void;
  readonly updateOutputNote: () => void;
}

async function handleDownloadRequestHandoff(
  dependencies: DownloadRequestHandoffDependencies,
  handoffDownload: HandoffDownloadRequest | undefined,
): Promise<void> {
  const {
    appState,
    preferencesReady,
    downloadSubfolderReady,
    runSingleDocumentsHandoff,
    analyze,
    applyQualityChoices,
    suppliedQualityChoices,
    startDownload,
    setFailure,
  } = dependencies;

  const mode = trackDownloadModeOrDefault(handoffDownload?.downloadMode);

  const hasDocuments =
    countTopicCompanionDocuments(handoffDownload?.documents) > 0;

  if (!isUsableDownloadHandoff(handoffDownload, mode, hasDocuments)) {
    return;
  }

  await Promise.all([preferencesReady, downloadSubfolderReady]);
  appState.sourceTabId = handoffDownload.sourceTabId ?? null;
  appState.sourcePageUrl = handoffDownload.sourceUrl || "";

  if (mode === "documents") {
    appState.singleDownloadDocuments = handoffDownload.documents || null;
    await runSingleDocumentsHandoff(handoffDownload);

    return;
  }

  const autoStart = configureVideoDownloadHandoff(
    dependencies,
    handoffDownload,
    mode,
  );

  try {
    if (handoffDownload.qualityOptions?.length) {
      applyQualityChoices(
        suppliedQualityChoices(handoffDownload.qualityOptions),
      );
    }

    if (!handoffDownload.qualityOptions?.length) {
      await analyze();
    }

    if (autoStart) {
      await startDownload();
    }
  } catch (error) {
    setFailure(
      autoStart
        ? "Download could not start"
        : "Could not analyze detected manifest",
      error,
    );
  }
}

function isUsableDownloadHandoff(
  handoffDownload: HandoffDownloadRequest | undefined,
  mode: TrackDownloadMode,
  hasDocuments: boolean,
): handoffDownload is HandoffDownloadRequest {
  if (!handoffDownload) {
    return false;
  }

  if (mode === "documents") {
    return hasDocuments;
  }

  return Boolean(handoffDownload.url);
}

function configureVideoDownloadHandoff(
  dependencies: DownloadRequestHandoffDependencies,
  handoffDownload: HandoffDownloadRequest,
  mode: TrackDownloadMode,
): boolean {
  const { appState, elements, updateOutputNote } = dependencies;
  const autoStart = handoffDownload.autoStart === true;

  const chosenFormat = outputFormatOrDefault(
    handoffDownload.outputFormat || DEFAULT_OUTPUT_FORMAT,
  );

  appState.selectedQualityManifestUrl =
    handoffDownload.selectedQualityUrl || null;

  appState.selectedSubtitleTrack = handoffDownload.subtitle || null;

  appState.singleDownloadDocuments =
    mode === "videos" ? null : handoffDownload.documents || null;

  appState.autoStart = autoStart;

  elements.videoTitle.textContent =
    handoffDownload.title || "Download your video";

  elements.sourceHost.textContent = "Detected stream";
  elements.container.value = chosenFormat;

  elements.filename.value = mediaFilename(
    handoffDownload.title || "video",
    chosenFormat,
  );

  elements.manifestUrl.value = handoffDownload.url;
  updateOutputNote();

  configureHandoffConcurrency(elements, handoffDownload.segmentConcurrency);
  configureHandoffSubtitle(elements, appState.selectedSubtitleTrack);

  return autoStart;
}

function configureHandoffConcurrency(
  elements: DownloadRequestHandoffDependencies["elements"],
  segmentConcurrency: number | undefined,
): void {
  if (typeof segmentConcurrency !== "number") {
    return;
  }

  elements.concurrency.value = String(clampConcurrency(segmentConcurrency));
}

function configureHandoffSubtitle(
  elements: DownloadRequestHandoffDependencies["elements"],
  subtitle: KnownSubtitleTrack | null,
): void {
  if (!subtitle) {
    return;
  }

  elements.subtitleNote.hidden = false;
  elements.subtitleNote.textContent = `${subtitle.language || "Subtitle"} is selected.`;
}

async function handleTrackDownloadHandoff(
  dependencies: DownloadRequestHandoffDependencies,
  trackDownload: TrackDownloadPlan | undefined,
): Promise<void> {
  const {
    appState,
    elements,
    preferencesReady,
    downloadSubfolderReady,
    renderTrackResourceProgress,
    setTrackResourceProgress,
    setStatus,
    runTrackDownloads,
  } = dependencies;

  if (!trackDownload?.topics?.length) {
    setStatus(
      "Track download unavailable",
      "Start a new track scan from the track page.",
    );

    return;
  }

  await Promise.all([preferencesReady, downloadSubfolderReady]);
  appState.activeTrackDownload = trackDownload;

  appState.trackCompletedIndices = new Set(
    trackDownload.completedTopicIndices || [],
  );

  appState.trackDownloadedDocumentsByKey = new Map();

  const mode = trackDownloadModeOrDefault(trackDownload.trackDownloadMode);

  const resourcePlan = createTrackResourcePlan(trackDownload.topics, {
    mode,
    includeSubtitles:
      mode !== "documents" &&
      trackDownload.subtitleDownloadPreference !== "none",
  });

  renderTrackResourceProgress(resourcePlan);

  for (const resource of resourcePlan) {
    const topic = trackDownload.topics[resource.topicOrder];

    if (
      typeof topic?.topicIndex === "number" &&
      appState.trackCompletedIndices.has(topic.topicIndex)
    ) {
      setTrackResourceProgress(resource.id, "completed", 100);
    }
  }

  if (elements.downloadCard) {
    elements.downloadCard.dataset.mode = "track";
  }

  elements.videoTitle.textContent = trackDownload.title || "Track";
  elements.sourceHost.textContent = "Track download";
  elements.trackDownloadNote.hidden = false;
  elements.trackDownloadNote.dataset.tone = "info";

  elements.trackDownloadNote.textContent =
    mode === "documents"
      ? `${trackDownload.topics.length} topics queued for documents download. Folder names follow the track outline.`
      : `${trackDownload.topics.length} video topics are queued. Folder names follow the track outline.`;

  await runTrackDownloads(trackDownload);
}

export function initializeDownloadRequestHandoffs(
  dependencies: DownloadRequestHandoffDependencies,
): void {
  const { downloadRequestId, trackDownloadId, setFailure } = dependencies;

  if (downloadRequestId) {
    chrome.runtime
      .sendMessage({ type: "take-download-request", downloadRequestId })
      .then(
        ({
          download: handoffDownload,
        }: {
          download?: HandoffDownloadRequest;
        }) => handleDownloadRequestHandoff(dependencies, handoffDownload),
      )
      .catch((error: unknown) =>
        setFailure("Could not open the requested download", error),
      );
  }

  if (!trackDownloadId) {
    return;
  }

  chrome.runtime
    .sendMessage({ type: "take-track-download", trackDownloadId })
    .then(({ trackDownload }: { trackDownload?: TrackDownloadPlan }) =>
      handleTrackDownloadHandoff(dependencies, trackDownload),
    )
    .catch((error: unknown) => setFailure("Track download unavailable", error));
}
