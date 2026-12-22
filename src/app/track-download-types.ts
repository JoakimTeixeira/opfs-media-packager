import type {
  TrackDownloadMode,
  OutputFormat,
} from "../lib/downloads/download-preferences.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import type { RemuxErrorKind } from "../lib/downloads/large-file-remux.ts";
import type {
  TrackResourceKind,
  TrackResourceStatus,
} from "../lib/downloads/track-resources.ts";
import type { UsableTrackTopic } from "../lib/track/track-plan.ts";
import type { DownloadedDocumentRecord } from "./document-types.ts";

export type TrackTopicFailureKind = RemuxErrorKind;

export type TrackTopicAttempt =
  | {
      readonly status: "completed";
      readonly skippedExisting?: boolean;
      readonly skippedVideoCount?: number;
    }
  | { readonly status: "cancelled" }
  | {
      readonly status: "failed";
      readonly kind: TrackTopicFailureKind;
      readonly message: string;
    };

export interface TrackExtraVideoDownload {
  readonly url: string;
  readonly title: string;
  readonly sourceUrl?: string;
  readonly embedUrl?: string;
  readonly kind?: "master" | "media" | "direct";
  readonly qualityOptions?: readonly VideoQualityOption[];
  readonly subtitles?: readonly KnownSubtitleTrack[];
}

export interface SavedTopicVideoArtifact {
  readonly sourceUrl: string;
  readonly filename: string;
  readonly alreadyDownloaded?: boolean;
}

export interface TopicResourceDownloadOptions {
  readonly topicOrder?: number;
  readonly resourceIdFor?: (
    kind: TrackResourceKind,
    ordinal: number,
  ) => string | null;
  readonly onResourceState?: (
    resourceId: string | null,
    status: TrackResourceStatus,
    percentage: number,
    detail?: string,
  ) => void;
  readonly downloadedDocumentsByKey?: Map<string, DownloadedDocumentRecord>;
  readonly currentFolderPath?: readonly string[];
  readonly savedVideos?: readonly SavedTopicVideoArtifact[];
  readonly extraVideoSources?: readonly (string | undefined)[];
  readonly onStepDone?: () => void;
  readonly onDocumentFailed?: (label: string) => void;
  readonly retryDelayMs?: number;
}

export interface TrackTopicDownload {
  readonly topicIndex?: number;
  readonly url?: string;
  readonly title?: string;
  readonly primaryVideoTitle?: string;
  readonly extraVideos?: readonly TrackExtraVideoDownload[];
  readonly sourceUrl?: string;
  readonly embedUrl?: string;
  readonly kind?: "master" | "media" | "direct";
  readonly folderPath?: readonly string[];
  readonly qualityOptions?: readonly VideoQualityOption[];
  readonly subtitles?: readonly KnownSubtitleTrack[];
  readonly documents?: TopicCompanionDocuments;
  readonly trackTopic?: UsableTrackTopic;
}

export interface TrackDownloadPlan {
  readonly title?: string;
  readonly sourceTabId?: number | null;
  readonly trackUrl?: string;
  readonly topics?: readonly TrackTopicDownload[];
  readonly completedTopicIndices?: readonly number[];
  readonly outputFormat?: OutputFormat;
  readonly trackQualityPreference?: string;
  readonly preferredQualityLabel?: string;
  readonly subtitleDownloadPreference?: string;
  readonly trackDownloadMode?: TrackDownloadMode;
  readonly segmentConcurrency?: number;
}
