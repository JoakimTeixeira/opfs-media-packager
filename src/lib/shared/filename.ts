import {
  DEFAULT_OUTPUT_FORMAT,
  type OutputFormat,
} from "../downloads/download-preferences.ts";
import { trimCharactersAtEdges } from "./text-normalization.ts";

const MAX_SAFE_FILENAME_STEM_LENGTH = 116;

/**
 * Converts a detected media title to a Windows-safe filename stem.
 * Emoji/icons are removed; `:` and `|` become readable separators.
 */
export function sanitizeFilenameStem(value: string): string {
  const normalized = value
    // Unicode NFKC makes equivalent characters use one consistent form.
    .normalize("NFKC")
    .replace(
      /[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D]/gu,
      "",
    )
    .replace(/[:|–—]/g, " - ")
    .replace(/[,;]/g, " ")
    .replace(/[<>"/\\?*\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .split("-")
    .map((part) => part.trim())
    .join(" - ")
    .replace(/(?: - ){2,}/g, " - ");

  return (
    trimCharactersAtEdges(normalized, ".-", true).slice(
      0,
      MAX_SAFE_FILENAME_STEM_LENGTH,
    ) || "video"
  );
}

export function mediaFilename(title: string, extension: OutputFormat): string {
  return `${sanitizeFilenameStem(title.replace(/\.(mp4|mkv)$/i, ""))}.${extension}`;
}

export function videoFilename(title: string): string {
  return mediaFilename(title, DEFAULT_OUTPUT_FORMAT);
}

export function subtitleFilename(
  videoName: string,
  subtitleUrl: string,
): string {
  const extension =
    /\.(vtt|srt)$/i.exec(new URL(subtitleUrl).pathname)?.[1]?.toLowerCase() ||
    "vtt";

  return `${videoName.replace(/\.(mp4|mkv)$/i, "")}.${extension}`;
}
