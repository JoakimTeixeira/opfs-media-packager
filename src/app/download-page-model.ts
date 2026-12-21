import type { DownloadedDocumentRecord } from "./document-types.ts";
import type { TrackDownloadPlan } from "./track-download-types.ts";
import type { MasterManifestAnalysis } from "../hls-parser.ts";
import { DEFAULT_DOWNLOAD_SUBFOLDER } from "../lib/downloads/download-subfolder.ts";
import {
  OUTPUT_FORMAT_OPTIONS,
  SEGMENT_CONCURRENCY_OPTIONS,
  type TrackDownloadMode,
  renderPreferenceOptions,
} from "../lib/downloads/download-preferences.ts";
import type { TrackResourceProgress } from "../lib/downloads/track-resources.ts";
import { dataAttributeValue, requireElement } from "../lib/shared/dom.ts";
import { icon, type IconName } from "../lib/shared/icons.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import { sweepStaleOpfsJobs } from "./opfs-workspace.ts";

type TerminalDownloadState = "cancelled" | "failed" | "interrupted";

type ActiveDownloadLifecycleState = "running" | "completed";

type DownloadJobState = ActiveDownloadLifecycleState | TerminalDownloadState;

export interface ActiveDownloadJob {
  readonly state: DownloadJobState;
  readonly filename: string;
  readonly completedSegments: number;
  readonly totalSegments: number;
  readonly startedAt: number;
  readonly updatedAt?: number;
  readonly error?: string;
}

export interface HandoffDownloadRequest {
  readonly url: string;
  readonly selectedQualityUrl?: string;
  readonly title?: string;
  readonly sourceUrl?: string;
  readonly sourceTabId?: number | null;
  readonly qualityOptions?: readonly VideoQualityOption[];
  readonly downloadMode?: TrackDownloadMode;
  readonly segmentConcurrency?: number;
  readonly outputFormat?: string;
  readonly autoStart?: boolean;
  readonly subtitle?: KnownSubtitleTrack | null;
  readonly documents?: TopicCompanionDocuments | null;
}

export interface DownloadPageState {
  manifestAnalysis: MasterManifestAnalysis | null;
  controller: AbortController | null;
  selectedQualityManifestUrl: string | null;
  selectedSubtitleTrack: KnownSubtitleTrack | null;
  sourcePageUrl: string;
  sourceTabId: number | null;
  autoStart: boolean;
  activeDownloadJob: ActiveDownloadJob | null;
  activeTrackDownload: TrackDownloadPlan | null;
  trackCompletedIndices: Set<number>;
  trackDownloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>;
  trackExistingDownloads: Set<string> | null;
  trackExistingDownloadPathsById: Map<number, string>;
  trackRunActive: boolean;
  userSelectedQualityForUrl: string;
  trackDownloadCancelled: boolean;
  trackVideoActive: boolean;
  trackVideoSkipped: boolean;
  trackFolderSegments: readonly string[];
  downloadSubfolder: string;
  keepAliveDepth: number;
  activeOpfsJobDir: string | null;
  singleDownloadDocuments: TopicCompanionDocuments | null;
  trackResources: TrackResourceProgress[];
  currentTrackResourceId: string | null;
  currentTrackTopicOrder: number;
}

export function createDownloadPageElements() {
  const elements = {
    manifestUrl: requireElement<HTMLInputElement>("#manifest-url"),
    qualitySelect: requireElement<HTMLSelectElement>("#quality"),
    filename: requireElement<HTMLInputElement>("#filename"),
    container: requireElement<HTMLSelectElement>("#container"),
    concurrency: requireElement<HTMLSelectElement>("#concurrency"),
    analyzeButton: requireElement<HTMLButtonElement>("#analyze"),
    downloadButton: requireElement<HTMLButtonElement>("#download"),
    downloadLabel: requireElement<HTMLElement>("#download-label"),
    cancelButton: requireElement<HTMLButtonElement>("#cancel"),
    skipVideoButton: requireElement<HTMLButtonElement>("#skip-video"),
    downloadCard: requireElement<HTMLElement>(".download-card"),
    statusPanel: requireElement<HTMLElement>(".status"),
    message: requireElement<HTMLElement>("#message"),
    details: requireElement<HTMLElement>("#details"),
    progress: requireElement<HTMLProgressElement>("#progress"),
    subtitleNote: requireElement<HTMLElement>("#subtitle-note"),
    trackDownloadNote: requireElement<HTMLElement>("#track-download-note"),
    trackResourcesPanel: requireElement<HTMLElement>("#track-resources"),
    trackOverallLabel: requireElement<HTMLElement>("#track-overall-label"),
    trackResourceCount: requireElement<HTMLElement>("#track-resource-count"),
    trackOverallProgressBar: requireElement<HTMLProgressElement>(
      "#track-overall-progress-bar",
    ),
    trackResourceList: requireElement<HTMLOListElement>("#track-resource-list"),
    sourceHost: requireElement<HTMLElement>("#source-host"),
    videoTitle: requireElement<HTMLElement>("#video-title"),
    formatNote: requireElement<HTMLElement>("#format-note"),
    downloadSubfolderStatus: requireElement<HTMLElement>(
      "#download-subfolder-status",
    ),
    downloadSubfolderInput: requireElement<HTMLInputElement>(
      "#download-subfolder",
    ),
    saveDownloadSubfolderButton: requireElement<HTMLButtonElement>(
      "#save-download-subfolder",
    ),
    copyManifestButton: requireElement<HTMLButtonElement>("#copy-manifest"),
  };

  for (const placeholder of document.querySelectorAll("[data-icon]")) {
    const name = dataAttributeValue(placeholder, "icon") as
      IconName | undefined;

    if (!name) {
      continue;
    }

    placeholder.replaceWith(icon(name, [...placeholder.classList]));
  }

  renderPreferenceOptions(elements.container, OUTPUT_FORMAT_OPTIONS);
  renderPreferenceOptions(elements.concurrency, SEGMENT_CONCURRENCY_OPTIONS);

  requireElement<HTMLElement>("#build-version").textContent =
    `v${chrome.runtime.getManifest().version}`;

  return Object.freeze(elements);
}

export function createDownloadPageState(): DownloadPageState {
  const appState: DownloadPageState = {
    manifestAnalysis: null,
    controller: null,
    selectedQualityManifestUrl: null,
    selectedSubtitleTrack: null,
    sourcePageUrl: "",
    sourceTabId: null,
    autoStart: false,
    activeDownloadJob: null,
    activeTrackDownload: null,
    trackCompletedIndices: new Set<number>(),
    trackDownloadedDocumentsByKey: new Map<string, DownloadedDocumentRecord>(),
    trackExistingDownloads: null,
    trackExistingDownloadPathsById: new Map<number, string>(),
    trackRunActive: false,
    userSelectedQualityForUrl: "",
    trackDownloadCancelled: false,
    trackVideoActive: false,
    trackVideoSkipped: false,
    trackFolderSegments: [],
    downloadSubfolder: DEFAULT_DOWNLOAD_SUBFOLDER,
    keepAliveDepth: 0,
    activeOpfsJobDir: null,
    singleDownloadDocuments: null,
    trackResources: [],
    currentTrackResourceId: null,
    currentTrackTopicOrder: 0,
  };

  sweepStaleOpfsJobs(appState.activeOpfsJobDir).catch(() => {});

  return appState;
}
