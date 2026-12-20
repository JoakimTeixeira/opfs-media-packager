import { externalRecord } from "../lib/security/external-values.ts";
import { isManifestUrlExpiring } from "../lib/media/manifest-expiry.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import type {
  TrackDownloadPlan,
  TrackTopicDownload,
} from "./track-download-types.ts";

function refreshedStreamKind(
  value: unknown,
  fallback: TrackTopicDownload["kind"],
): TrackTopicDownload["kind"] {
  if (value === "master" || value === "media" || value === "direct") {
    return value;
  }

  return fallback;
}

export function isTrackVideoManifestExpiring(
  videoEntry: TrackTopicDownload,
  nowMs = Date.now(),
): boolean {
  if (videoEntry.url && isManifestUrlExpiring(videoEntry.url, nowMs)) {
    return true;
  }

  return Boolean(
    videoEntry.qualityOptions?.some((option) =>
      isManifestUrlExpiring(option.url, nowMs),
    ),
  );
}

function buildRefreshedVideoEntry(
  videoEntry: TrackTopicDownload,
  stream: Readonly<Record<string, unknown>>,
  freshUrl: string,
): TrackTopicDownload {
  const freshQualityOptions = Array.isArray(stream.qualityOptions)
    ? (stream.qualityOptions as readonly VideoQualityOption[])
    : videoEntry.qualityOptions;

  const freshSubtitles =
    Array.isArray(stream.subtitles) && stream.subtitles.length > 0
      ? (stream.subtitles as readonly KnownSubtitleTrack[])
      : videoEntry.subtitles;

  const freshEmbedUrl =
    typeof stream.embedUrl === "string" && stream.embedUrl.trim()
      ? stream.embedUrl.trim()
      : videoEntry.embedUrl;

  return Object.freeze({
    ...videoEntry,
    url: freshUrl,
    embedUrl: freshEmbedUrl,
    kind: refreshedStreamKind(stream.kind, videoEntry.kind),
    ...(freshQualityOptions ? { qualityOptions: freshQualityOptions } : {}),
    ...(freshSubtitles ? { subtitles: freshSubtitles } : {}),
  });
}

export async function refreshTrackVideoEmbedStream(
  videoEntry: TrackTopicDownload,
  trackDownload: TrackDownloadPlan,
): Promise<TrackTopicDownload | null> {
  if (!videoEntry.embedUrl && !videoEntry.sourceUrl) {
    return null;
  }

  const rawResponse = await chrome.runtime
    .sendMessage({
      type: "refresh-embed-stream",
      embedUrl: videoEntry.embedUrl || "",
      sourceUrl: videoEntry.sourceUrl || "",
      title: videoEntry.title || "",
      sourceTabId: trackDownload.sourceTabId ?? null,
    })
    .catch(() => null);

  const response = externalRecord(rawResponse);
  const stream = externalRecord(response?.stream);
  const freshUrl = typeof stream?.url === "string" ? stream.url.trim() : "";

  if (!stream || !freshUrl) {
    return null;
  }

  return buildRefreshedVideoEntry(videoEntry, stream, freshUrl);
}

export function applyRefreshedPrimaryVideoToPlan(
  plan: TrackDownloadPlan | null,
  refreshed: TrackTopicDownload,
): TrackDownloadPlan | null {
  if (!plan?.topics || typeof refreshed.topicIndex !== "number") {
    return plan;
  }

  const updatedTopics = plan.topics.map((topic) =>
    topic.topicIndex === refreshed.topicIndex
      ? Object.freeze({
          ...topic,
          url: refreshed.url,
          embedUrl: refreshed.embedUrl,
          kind: refreshed.kind,
          ...(refreshed.qualityOptions
            ? { qualityOptions: refreshed.qualityOptions }
            : {}),
          ...(refreshed.subtitles ? { subtitles: refreshed.subtitles } : {}),
        })
      : topic,
  );

  return Object.freeze({ ...plan, topics: updatedTopics });
}
