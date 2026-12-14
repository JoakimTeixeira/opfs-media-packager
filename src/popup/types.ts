import type { TrackOutline } from "../lib/track/track-plan.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import type { TrackDownloadMode } from "../lib/downloads/download-preferences.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";
import type { SubtitleTrackCandidate } from "../lib/subtitles/subtitle-tracks.ts";

export interface DetectedStream {
  readonly key: string;
  readonly url: string;
  readonly title: string;
  readonly kind?: string;
  readonly sourceUrl?: string;
  readonly subtitles?: readonly SubtitleTrackCandidate[];
  readonly qualityOptions?: readonly VideoQualityOption[];
}

export interface PopupState {
  readonly streams?: readonly DetectedStream[];
  readonly subtitles?: readonly SubtitleTrackCandidate[];
  readonly documents?: TopicCompanionDocuments | null;
  readonly trackOutline?: TrackOutline | null;
  readonly pageTitle?: string;
  readonly pageUrl?: string;
  readonly preferredOutput?: string;
  readonly preferredDownloadMode?: TrackDownloadMode;
  readonly preferredSegmentConcurrency?: number;
  readonly preferredQualityLabel: string;
}

export interface PopupUserSelection {
  downloadMode: TrackDownloadMode | null;
  segmentConcurrency: number | null;
}

export interface PopupRenderContext {
  readonly list: HTMLElement;
  readonly site: HTMLElement;
  readonly initialPageUrl: string;
  readonly tabId: number | null;
  readonly userSelection: PopupUserSelection;
  readonly announce: (message: string) => void;
}
