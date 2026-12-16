
import { isStoryboardSubtitleUrl } from "../lib/subtitles/subtitle-tracks.ts";
import type { ProbeSubtitleTrack } from "./types.ts";

export function firstStringField(
  record: Record<string, unknown>,
  keys: readonly string[],
): string {
  const key = keys.find((candidate) => typeof record[candidate] === "string");

  return key ? (record[key] as string) : "";
}

const EXPLICIT_SUBTITLE_URL_KEYS: readonly string[] = [
  "webvtt_file_url",
  "vtt_url",
  "subtitle_url",
  "captions_url",
  "transcript_url",
];

function isSkippedSubtitleRecord(
  record: Record<string, unknown>,
  trackKind: string,
): boolean {
  if (
    trackKind === "metadata" ||
    trackKind === "thumbnails" ||
    trackKind === "chapters"
  ) {
    return true;
  }

  const hasExplicitUrl = Boolean(
    firstStringField(record, EXPLICIT_SUBTITLE_URL_KEYS),
  );

  return record.enabled === false && !hasExplicitUrl;
}

function subtitleMetadataFromRecord(record: Record<string, unknown>): {
  readonly language: string;
  readonly label: string;
} {
  const language = firstStringField(record, [
    "srclang",
    "language",
    "lang",
    "language_code",
  ]).trim();

  const label = firstStringField(record, ["label", "name"]).trim();

  return { language, label };
}

function mediaTranscriptUrlFromRecord(
  record: Record<string, unknown>,
): string {
  const rawId = record.media_transcript_id;

  if (isPositiveSafeTranscriptId(rawId) || isNumericTranscriptId(rawId)) {
    return new URL(`/media_transcripts/${rawId}.vtt`, location.origin).href;
  }

  return "";
}

function isPositiveSafeTranscriptId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isNumericTranscriptId(value: unknown): value is string {
  return typeof value === "string" && /^\d+$/.test(value);
}

function subtitleTrackFromRecord(
  record: Record<string, unknown>,
): ProbeSubtitleTrack | null {
  const trackKind = firstStringField(record, ["kind"]).toLowerCase();

  if (isSkippedSubtitleRecord(record, trackKind)) {
    return null;
  }

  const explicitSubtitleUrl = firstStringField(record, [
    "webvtt_file_url",
    "vtt_url",
    "subtitle_url",
    "captions_url",
    "transcript_url",
  ]);

  const rawUrl =
    explicitSubtitleUrl || firstStringField(record, ["src", "url", "file_url"]);

  if (!rawUrl || isStoryboardSubtitleUrl(rawUrl)) {
    return null;
  }

  const isSubtitleRecord =
    Boolean(explicitSubtitleUrl) ||
    /\.(?:vtt|srt|ttml|dfxp)(?:[?#]|$)/i.test(rawUrl) ||
    trackKind === "subtitles" ||
    trackKind === "captions";

  if (!isSubtitleRecord) {
    return null;
  }

  const { language, label } = subtitleMetadataFromRecord(record);

  return Object.freeze({ url: rawUrl, language, label });
}

export function subtitleTracksFromRecord(
  record: Record<string, unknown>,
): readonly ProbeSubtitleTrack[] {
  const trackKind = firstStringField(record, ["kind"]).toLowerCase();

  if (isSkippedSubtitleRecord(record, trackKind)) {
    return [];
  }

  const tracks: ProbeSubtitleTrack[] = [];
  const directTrack = subtitleTrackFromRecord(record);

  if (directTrack) {
    tracks.push(directTrack);
  }

  const transcriptUrl = mediaTranscriptUrlFromRecord(record);

  if (transcriptUrl) {
    const { language, label } = subtitleMetadataFromRecord(record);

    tracks.push(Object.freeze({ url: transcriptUrl, language, label }));
  }

  return tracks;
}
