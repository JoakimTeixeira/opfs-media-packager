import type { TrackTopicDownload } from "./track-download-types.ts";
import type { TrackDownloadMode } from "../lib/downloads/download-preferences.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";
import {
  classifyRemuxErrorKind,
  type RemuxErrorKind,
} from "../lib/downloads/large-file-remux.ts";
import { sanitizeFilenameStem } from "../lib/shared/filename.ts";
import {
  assignExtraMaterialOrdinals,
  extraMaterialLabel,
} from "../lib/materials/extra-material.ts";
import { isDirectVideoUrl } from "../lib/media/stream-identity.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";

export interface TrackRunStatistics {
  downloaded: number;
  skippedExisting: number;
  skippedVideoCount: number;
  completedTopics: number;
}

export function preferredTopicQuality(
  item: TrackTopicDownload,
  preference: string,
  trackQualityPreference = "best",
): VideoQualityOption | null {
  const qualityOptions = item.qualityOptions || [];

  if (trackQualityPreference === "smallest") {
    return qualityOptions.at(-1) || null;
  }

  const maximumHeight = Number(trackQualityPreference);

  if (Number.isFinite(maximumHeight) && maximumHeight > 0) {
    return (
      qualityOptions.find(
        (qualityOption) =>
          Number.parseInt(qualityOption.label, 10) <= maximumHeight,
      ) ||
      qualityOptions.at(-1) ||
      null
    );
  }

  return (
    qualityOptions.find(
      (qualityOption) => qualityOption.label === preference,
    ) ||
    qualityOptions[0] ||
    null
  );
}

export function isTopicAlreadyCompleted(
  item: TrackTopicDownload,
  completedSet: ReadonlySet<number>,
): boolean {
  return (
    typeof item.topicIndex === "number" && completedSet.has(item.topicIndex)
  );
}

export function classifyTrackTopicFailure(errorText: string): RemuxErrorKind {
  return classifyRemuxErrorKind(errorText);
}

const MAX_MISSING_RESOURCE_LABELS = 3;

export function missingResourcesFailureAttempt(
  failedResources: readonly string[],
) {
  const message = `Missing resources: ${failedResources.slice(0, MAX_MISSING_RESOURCE_LABELS).join(", ")}`;

  return Object.freeze({
    status: "failed" as const,
    kind: classifyTrackTopicFailure(message),
    message,
  });
}

function directVideoExtension(url: string): string {
  try {
    const match = /\.(mp4|m4v|webm|mov)$/i.exec(new URL(url).pathname);

    return match ? match[1].toLowerCase() : "mp4";
  } catch {
    return "mp4";
  }
}

export function directVideoFilename(title: string, url: string): string {
  const stem = sanitizeFilenameStem(
    title.replace(/\.(mp4|m4v|webm|mov|mkv)$/i, ""),
  );

  return `${stem}.${directVideoExtension(url)}`;
}

export function topicVideoEntries(
  item: TrackTopicDownload,
  collectDocumentSourceUrls: (
    documents: TopicCompanionDocuments | undefined,
  ) => readonly (string | undefined)[],
): readonly TrackTopicDownload[] {
  const primaryTitle = item.primaryVideoTitle || item.title;
  const extraVideos = item.extraVideos || [];

  const ordinals = assignExtraMaterialOrdinals(
    extraVideos.map((extra) => extra.sourceUrl),
    (item.documents?.extraNotes ?? []).map((note) => note.sourceUrl),
    collectDocumentSourceUrls(item.documents),
  ).videos;

  return [
    { ...item, title: primaryTitle },
    ...extraVideos.map((extra, extraIndex) => ({
      topicIndex: item.topicIndex,
      url: extra.url,
      title: extraMaterialLabel(
        item.title || primaryTitle || "",
        ordinals[extraIndex] ?? extraIndex + 1,
        extra.title,
      ),
      sourceUrl: extra.sourceUrl || item.sourceUrl,
      ...(extra.embedUrl ? { embedUrl: extra.embedUrl } : {}),
      ...(extra.kind ? { kind: extra.kind } : {}),
      folderPath: item.folderPath,
      qualityOptions: extra.qualityOptions,
      subtitles: extra.subtitles,
    })),
  ];
}

export function completedTrackDetails(
  totalTopics: number,
  topicWord: string,
  mode: TrackDownloadMode,
  runStats: TrackRunStatistics,
): string {
  if (runStats.skippedVideoCount > 0) {
    const skippedLabel =
      runStats.skippedVideoCount === 1 ? "video skipped" : "videos skipped";

    const processedTopicLabel =
      runStats.completedTopics === 1 ? "topic processed" : "topics processed";

    const existingSummary = runStats.skippedExisting
      ? ` · ${runStats.skippedExisting} already existed`
      : "";

    return `${runStats.completedTopics} ${processedTopicLabel} · ${runStats.skippedVideoCount} ${skippedLabel} by request${existingSummary}.`;
  }

  if (runStats.skippedExisting > 0 && runStats.downloaded === 0) {
    return `All ${totalTopics} ${topicWord} already existed in the selected track folders.`;
  }

  if (runStats.skippedExisting > 0) {
    return `${runStats.downloaded} downloaded, ${runStats.skippedExisting} already existed in the selected track folders.`;
  }

  if (mode === "documents") {
    return `Companion documents from ${totalTopics} ${topicWord} saved in the selected track folders.`;
  }

  if (mode === "all") {
    return `${totalTopics} ${topicWord} saved in the selected track folders.`;
  }

  return `${totalTopics} videos saved in the selected track folders.`;
}

export function emptyTrackErrorMessage(mode: TrackDownloadMode): string {
  if (mode === "documents") {
    return "This track scan did not find any downloadable companion documents.";
  }

  if (mode === "videos") {
    return "This track scan did not find any downloadable videos.";
  }

  return "This track scan did not find any downloadable videos, subtitles, or companion documents.";
}

export function isDirectTrackVideo(item: TrackTopicDownload): boolean {
  return item.kind === "direct" || isDirectVideoUrl(item.url || "");
}
