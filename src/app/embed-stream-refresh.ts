import { externalRecord } from "../lib/security/external-values.ts";
import { isManifestUrlExpiring } from "../lib/media/manifest-expiry.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import type { UsableTrackTopic } from "../lib/track/track-plan.ts";
import type {
  TrackDownloadPlan,
  TrackExtraVideoDownload,
  TrackTopicDownload,
} from "./track-download-types.ts";

export interface RefreshTrackVideoOptions {
  readonly isPrimary?: boolean;
  readonly forceRescan?: boolean;
}

export function trackTopicForEntry(
  videoEntry: TrackTopicDownload,
  plan: TrackDownloadPlan | null | undefined,
): UsableTrackTopic | undefined {
  if (videoEntry.trackTopic) {
    return videoEntry.trackTopic;
  }

  if (typeof videoEntry.topicIndex !== "number") {
    return undefined;
  }

  return plan?.topics?.find(
    (topic) => topic.topicIndex === videoEntry.topicIndex,
  )?.trackTopic;
}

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

function buildRefreshMessage(
  videoEntry: TrackTopicDownload,
  trackDownload: TrackDownloadPlan,
  trackTopic: UsableTrackTopic | undefined,
  options: RefreshTrackVideoOptions,
): Readonly<Record<string, unknown>> {
  const baseMessage = {
    type: "refresh-embed-stream",
    embedUrl: videoEntry.embedUrl || "",
    sourceUrl: videoEntry.sourceUrl || "",
    title: videoEntry.title || "",
    sourceTabId: trackDownload.sourceTabId ?? null,
  };

  if (!trackTopic) {
    return baseMessage;
  }

  return {
    ...baseMessage,
    trackTopic,
    ...(trackDownload.trackUrl ? { trackUrl: trackDownload.trackUrl } : {}),
    isPrimary: options.isPrimary !== false,
    ...(options.forceRescan ? { forceRescan: true } : {}),
  };
}

export async function refreshTrackVideoEmbedStream(
  videoEntry: TrackTopicDownload,
  trackDownload: TrackDownloadPlan,
  options: RefreshTrackVideoOptions = {},
): Promise<TrackTopicDownload | null> {
  const trackTopic = trackTopicForEntry(videoEntry, trackDownload);

  if (!videoEntry.embedUrl && !videoEntry.sourceUrl && !trackTopic) {
    return null;
  }

  const rawResponse = await chrome.runtime
    .sendMessage(
      buildRefreshMessage(videoEntry, trackDownload, trackTopic, options),
    )
    .catch(() => null);

  const response = externalRecord(rawResponse);
  const stream = externalRecord(response?.stream);
  const freshUrl = typeof stream?.url === "string" ? stream.url.trim() : "";

  if (!stream || !freshUrl) {
    return null;
  }

  return buildRefreshedVideoEntry(videoEntry, stream, freshUrl);
}

function updateExtraVideoEntry(
  extra: TrackExtraVideoDownload,
  refreshed: TrackTopicDownload,
  previousUrl: string,
): TrackExtraVideoDownload {
  if (extra.url !== previousUrl || !refreshed.url) {
    return extra;
  }

  return Object.freeze({
    ...extra,
    url: refreshed.url,
    ...(refreshed.embedUrl ? { embedUrl: refreshed.embedUrl } : {}),
    ...(refreshed.kind ? { kind: refreshed.kind } : {}),
    ...(refreshed.qualityOptions
      ? { qualityOptions: refreshed.qualityOptions }
      : {}),
    ...(refreshed.subtitles ? { subtitles: refreshed.subtitles } : {}),
  });
}

export function applyRefreshedExtraVideoToPlan(
  plan: TrackDownloadPlan | null,
  refreshed: TrackTopicDownload,
  previousUrl: string,
): TrackDownloadPlan | null {
  if (!plan?.topics || typeof refreshed.topicIndex !== "number") {
    return plan;
  }

  const updatedTopics = plan.topics.map((topic) =>
    topic.topicIndex === refreshed.topicIndex && topic.extraVideos?.length
      ? Object.freeze({
          ...topic,
          extraVideos: topic.extraVideos.map((extra) =>
            updateExtraVideoEntry(extra, refreshed, previousUrl),
          ),
        })
      : topic,
  );

  return Object.freeze({ ...plan, topics: updatedTopics });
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
