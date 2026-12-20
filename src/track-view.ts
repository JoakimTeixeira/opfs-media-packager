import type { TrackDownloadMode } from "./lib/downloads/download-preferences.ts";
import {
  isTopicDownloadableForMode,
  type TopicCompanionDocuments,
} from "./lib/materials/topic-assets.ts";
import type { VideoQualityOption } from "./lib/media/hls-master.ts";
import {
  uniqueKnownSubtitleTracks,
  type KnownSubtitleTrack,
} from "./lib/subtitles/subtitle-tracks.ts";

export interface DiscoveredTopic {
  readonly topicIndex: number;
  readonly title: string;
  readonly url?: string;
  readonly folderPath: readonly string[];
  readonly qualityOptions: readonly VideoQualityOption[];
  readonly subtitles?: readonly KnownSubtitleTrack[];
  readonly extraVideos?: readonly {
    readonly title: string;
    readonly url: string;
  }[];
  readonly documents?: TopicCompanionDocuments;
}

export interface TrackScan {
  readonly title: string;
  readonly nextTopicIndex: number;
  readonly topics: { readonly length: number };
  readonly status: "scanning" | "ready";
  readonly rateLimited?: boolean;
  readonly discovered: readonly DiscoveredTopic[];
}

export type TopicResourceKind =
  | "video"
  | "quality"
  | "subtitle"
  | "markdown"
  | "pdf"
  | "image"
  | "file"
  | "diagram"
  | "slides";

interface TopicResourceCount {
  readonly kind: TopicResourceKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly count: number;
}

export const TOPIC_RESOURCE_COLUMNS: readonly Omit<
  TopicResourceCount,
  "count"
>[] = Object.freeze([
  { kind: "video", label: "Videos", shortLabel: "Vid." },
  { kind: "quality", label: "Quality options", shortLabel: "Qual." },
  { kind: "subtitle", label: "Subtitles", shortLabel: "Sub." },
  { kind: "markdown", label: "Markdown files", shortLabel: "MD" },
  { kind: "pdf", label: "PDF files", shortLabel: "PDF" },
  { kind: "image", label: "Images", shortLabel: "Img." },
  { kind: "file", label: "Other files", shortLabel: "File" },
  { kind: "diagram", label: "Diagrams", shortLabel: "Diag." },
  { kind: "slides", label: "Slide decks", shortLabel: "Slides" },
]);

export function topicResourceCounts(
  topic: DiscoveredTopic,
): readonly TopicResourceCount[] {
  const files = topic.documents?.files ?? [];
  const markdownFiles = files.filter((file) => file.kind === "md").length;
  const pdfFiles = files.filter((file) => file.kind === "pdf").length;
  const imageFiles = files.filter((file) => file.kind === "image").length;
  const slidesFiles = files.filter((file) => file.kind === "pptx").length;

  const otherFiles =
    files.length - markdownFiles - pdfFiles - imageFiles - slidesFiles;

  const resourceCounts: Readonly<Record<TopicResourceKind, number>> = {
    video: hasTopicVideo(topic) ? 1 + (topic.extraVideos?.length ?? 0) : 0,
    quality: topic.qualityOptions.length,
    subtitle: uniqueTopicSubtitleLanguages(topic).length,
    markdown:
      (topic.documents?.markdown ? 1 : 0) +
      (topic.documents?.extraNotes?.length ?? 0) +
      markdownFiles,
    pdf: (topic.documents?.pdfs.length ?? 0) + pdfFiles,
    image: (topic.documents?.images.length ?? 0) + imageFiles,
    file: otherFiles,
    diagram: topic.documents?.diagrams.length ?? 0,
    slides: (topic.documents?.slides.length ?? 0) + slidesFiles,
  };

  return TOPIC_RESOURCE_COLUMNS.map((resourceColumn) => ({
    ...resourceColumn,
    count: resourceCounts[resourceColumn.kind],
  }));
}

export function uniqueTopicSubtitleLanguages(
  topic: DiscoveredTopic,
): readonly string[] {
  return uniqueKnownSubtitleTracks(topic.subtitles).map(
    (subtitle) => subtitle.language,
  );
}

export function hasTopicVideo(topic: DiscoveredTopic): boolean {
  return Boolean(topic.url?.trim()) || topic.qualityOptions.length > 0;
}

export function isTopicSelectable(
  topic: DiscoveredTopic,
  mode: TrackDownloadMode,
): boolean {
  return isTopicDownloadableForMode(topic, mode);
}

export function selectableTopicsForScan(
  scan: TrackScan,
  mode: TrackDownloadMode,
): readonly DiscoveredTopic[] {
  return scan.discovered.filter((topic) => isTopicSelectable(topic, mode));
}

export function selectedIndicesForScan(
  scan: TrackScan,
  mode: TrackDownloadMode,
  deselectedTopicIndices: ReadonlySet<number>,
): number[] {
  return selectableTopicsForScan(scan, mode)
    .map((topic) => topic.topicIndex)
    .filter((topicIndex) => !deselectedTopicIndices.has(topicIndex));
}

export function setTopicSelected(
  deselectedTopicIndices: Set<number>,
  topicIndex: number,
  selected: boolean,
): void {
  if (selected) {
    deselectedTopicIndices.delete(topicIndex);

    return;
  }

  deselectedTopicIndices.add(topicIndex);
}

export function trackRenderSignature(
  mode: TrackDownloadMode,
  sorted: readonly DiscoveredTopic[],
): string {
  return JSON.stringify([
    mode,
    sorted.map((topic) => [
      topic.topicIndex,
      topic.title,
      topic.url || "",
      topic.folderPath,
      topic.qualityOptions.length,
      topic.extraVideos?.length ?? 0,
      uniqueTopicSubtitleLanguages(topic),
      topicResourceCounts(topic).map((resource) => resource.count),
    ]),
  ]);
}

export function pluralize(count: number, singular: string): string {
  return count === 1 ? singular : `${singular}s`;
}

export function downloadButtonLabel(
  selectedCount: number,
  total: number,
  mode: TrackDownloadMode,
): string {
  if (total === 0) {
    return mode === "documents"
      ? "Download documents"
      : "Download selected topics";
  }

  if (selectedCount === 0) {
    return "Select at least one topic";
  }

  const prefix = mode === "documents" ? "Download documents for " : "Download ";

  if (selectedCount === total) {
    return `${prefix}all ${total} ${pluralize(total, "topic")}`;
  }

  return `${prefix}${selectedCount} selected ${pluralize(selectedCount, "topic")}`;
}

export function selectionUnitLabel(
  mode: TrackDownloadMode,
  allHaveVideo: boolean,
): "topic" | "video" {
  if (mode === "documents") {
    return "topic";
  }

  if (mode === "all" && !allHaveVideo) {
    return "topic";
  }

  return "video";
}

export function emptySelectionLabel(mode: TrackDownloadMode): string {
  if (mode === "documents") {
    return "No companion documents detected yet";
  }

  if (mode === "videos") {
    return "No videos detected yet";
  }

  return "No downloadable topics detected yet";
}

function readyStatusLabels(
  selectableCount: number,
  mode: TrackDownloadMode,
  allHaveVideo: boolean,
): { readonly readyLabel: string; readonly summaryText: string } {
  if (mode === "documents") {
    return {
      readyLabel: `${selectableCount} ${pluralize(selectableCount, "topic")} with documents ready`,
      summaryText: `${selectableCount} ${pluralize(selectableCount, "topic")} with companion documents found. Uncheck any topic you want to skip.`,
    };
  }

  if (mode === "all" && !allHaveVideo) {
    return {
      readyLabel: `${selectableCount} ${pluralize(selectableCount, "topic")} ready`,
      summaryText: `${selectableCount} ${pluralize(selectableCount, "topic")} with downloadable content found. Uncheck any topic you want to skip.`,
    };
  }

  return {
    readyLabel: `${selectableCount} ${pluralize(selectableCount, "stream topic")} ready`,
    summaryText: `${selectableCount} ${pluralize(selectableCount, "playable topic")} found. Uncheck any topic you want to skip.`,
  };
}

export function scanStatusCopy(
  scan: TrackScan,
  checked: number,
  selectableCount: number,
  mode: TrackDownloadMode,
  allHaveVideo: boolean,
): Readonly<{ progressText: string; summaryText: string }> {
  if (scan.status !== "ready") {
    return Object.freeze({
      progressText: `Checking topic ${checked} of ${scan.topics.length}…`,
      summaryText:
        "Scanning topics headlessly using your signed-in browser session with polite request pacing. You can choose settings while this finishes.",
    });
  }

  const { readyLabel, summaryText } = readyStatusLabels(
    selectableCount,
    mode,
    allHaveVideo,
  );

  if (scan.rateLimited) {
    return Object.freeze({
      progressText: `Rate limit reached · ${readyLabel}`,
      summaryText: `The source site temporarily rate-limited requests, so scanning paused to protect your session. Wait a few minutes before scanning again, or download the ${selectableCount} ${pluralize(selectableCount, "topic")} already found.`,
    });
  }

  return Object.freeze({
    progressText: readyLabel,
    summaryText,
  });
}
