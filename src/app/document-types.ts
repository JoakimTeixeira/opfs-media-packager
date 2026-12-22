import type {
  TrackResourceKind,
  TrackResourceStatus,
} from "../lib/downloads/track-resources.ts";
import type { TopicFileAsset } from "../lib/materials/topic-assets.ts";
import type { DownloadedArtifactAnnotation } from "../lib/materials/topic-markdown.ts";

type CompanionDocumentKind = "diagram" | "slides" | "note";

type DownloadedDocumentKind = TopicFileAsset["kind"] | CompanionDocumentKind;

export interface DownloadedDocumentRecord {
  readonly url: string;
  readonly canonicalKey: string;
  readonly kind: DownloadedDocumentKind;
  readonly filename: string;
  readonly folderPath: readonly string[];
  readonly status: "downloaded" | "failed";
}

export interface ExportDiagramResponse {
  readonly ok?: boolean;
  readonly svg?: string;
  readonly error?: string;
}

export interface ExportSlidesResponse {
  readonly ok?: boolean;
  readonly pdfBase64?: string;
  readonly pptxBase64?: string;
  readonly error?: string;
}

export interface DocumentBatchContext {
  readonly topicTitle: string;
  readonly topicOrder: number;
  readonly extraNoteOrdinals: readonly number[];
  readonly ordinalBySource: ReadonlyMap<string, number>;
  readonly signal: AbortSignal;
  readonly usedFilenames: Set<string>;
  readonly downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>;
  readonly topicArtifacts: DownloadedArtifactAnnotation[];
  readonly currentFolderPath: readonly string[];
  readonly warnings: string[];
  readonly resourceIdFor: (
    kind: TrackResourceKind,
    ordinal: number,
  ) => string | null;
  readonly onResourceState: (
    resourceId: string | null,
    status: TrackResourceStatus,
    percentage: number,
  ) => void;
  activeResourceId: string | null;
  readonly onStepDone?: () => void;
  readonly onDocumentFailed?: (label: string) => void;
  readonly retryDelayMs?: number;
}
