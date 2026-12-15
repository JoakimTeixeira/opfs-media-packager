import {
  cleanCandidateUrl,
  decodeHtmlEntities,
  isSafeHttpsUrl,
  scoreManifestUrl,
} from "./link-extraction.ts";
import { subtitleTracksFromRecord } from "./subtitle-records.ts";
import { isDirectVideoUrl } from "../lib/media/stream-identity.ts";
import { isStoryboardSubtitleUrl } from "../lib/subtitles/subtitle-tracks.ts";
import type { ExternalValue } from "../lib/security/external-values.ts";
import type { ExtractedMedia, ProbeSubtitleTrack } from "./types.ts";

export const m3u8Pattern =
  /https?:\/\/[^\s"'<>\\]+?\.m3u8?(?:\?[^\s"'<>\\]*)?/gi;
export const subtitlePattern =
  /https?:\/\/[^\s"'<>\\]+?\.(?:vtt|srt|ttml|dfxp)(?:\?[^\s"'<>\\]*)?/gi;

const DIRECT_VIDEO_RECORD_KEYS: readonly string[] = [
  "blob_url",
  "downloadurl",
  "download_url",
  "playback_url",
  "video_url",
  "original",
  "mp4",
  "src",
  "url",
];

function directVideosFromRecord(
  record: Record<string, ExternalValue>,
): readonly string[] {
  const results: string[] = [];

  for (const key of DIRECT_VIDEO_RECORD_KEYS) {
    const value = record[key];

    if (typeof value !== "string") {
      continue;
    }

    const cleaned = cleanCandidateUrl(decodeHtmlEntities(value));

    if (isSafeHttpsUrl(cleaned) && isDirectVideoUrl(cleaned)) {
      results.push(cleaned);
    }
  }

  return results;
}

function appendUniqueMediaUrls(
  candidates: readonly string[],
  seen: Set<string>,
  target: string[],
): void {
  for (const candidate of candidates) {
    if (seen.has(candidate)) {
      continue;
    }

    seen.add(candidate);
    target.push(candidate);
  }
}

/**
 * Walks a parsed JSON payload breadth-first so top-level media/subtitle
 * fields are always visited before deep rich-text bodies.
 */
export function extractMediaFromJson(root: ExternalValue): ExtractedMedia {
  const manifests: string[] = [];
  const directVideos: string[] = [];
  const subtitles: ProbeSubtitleTrack[] = [];
  const seen = new Set<string>();
  const queue: ExternalValue[] = [root];

  const addSubtitle = (rawUrl: string, language = "", label = ""): void => {
    const cleaned = cleanCandidateUrl(rawUrl);

    if (
      !isSafeHttpsUrl(cleaned) ||
      isStoryboardSubtitleUrl(cleaned) ||
      seen.has(cleaned)
    ) {
      return;
    }

    seen.add(cleaned);

    subtitles.push(
      Object.freeze({
        url: cleaned,
        language: typeof language === "string" ? language.trim() : "",
        label: typeof label === "string" ? label.trim() : "",
      }),
    );
  };

  const scanString = (value: string): void => {
    const normalized =
      value.includes(String.raw`\/`) ||
      value.includes("&amp;") ||
      value.includes(String.raw`\u0026`)
        ? decodeHtmlEntities(value)
        : value;

    if (normalized.includes(".m3u8") || normalized.includes(".m3u")) {
      for (const match of normalized.matchAll(m3u8Pattern)) {
        const cleaned = cleanCandidateUrl(match[0]);

        if (isSafeHttpsUrl(cleaned) && !seen.has(cleaned)) {
          seen.add(cleaned);
          manifests.push(cleaned);
        }
      }
    }

    if (/\.(?:vtt|srt|ttml|dfxp)/i.test(normalized)) {
      for (const match of normalized.matchAll(subtitlePattern)) {
        addSubtitle(match[0]);
      }
    }
  };

  const cursor = { head: 0 };

  while (cursor.head < queue.length && cursor.head < 30000) {
    const current = queue[cursor.head];

    cursor.head += 1;

    if (!current) {
      continue;
    }

    if (typeof current === "string") {
      scanString(current);
      continue;
    }

    if (typeof current !== "object") {
      continue;
    }

    if (Array.isArray(current)) {
      queue.push(...current);
      continue;
    }

    const record = current as Record<string, ExternalValue>;

    for (const track of subtitleTracksFromRecord(record)) {
      addSubtitle(track.url, track.language, track.label);
    }

    appendUniqueMediaUrls(directVideosFromRecord(record), seen, directVideos);

    queue.push(...Object.values(record));
  }

  manifests.sort(
    (left, right) => scoreManifestUrl(right) - scoreManifestUrl(left),
  );

  return Object.freeze({
    mediaUrl: manifests[0] || directVideos[0] || "",
    subtitles: Object.freeze(subtitles.slice(0, 10)),
  });
}
