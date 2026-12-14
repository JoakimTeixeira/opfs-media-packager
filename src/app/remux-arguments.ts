import type { OutputFormat } from "../lib/downloads/download-preferences.ts";

export function buildInputArgs(
  partPaths: readonly string[],
  manifestName: string,
): { readonly args: readonly string[]; readonly needsConcat: boolean } {
  if (partPaths.length === 1 && partPaths[0]?.endsWith(".mp4")) {
    return { args: ["-i", partPaths[0]], needsConcat: false };
  }

  return {
    args: [
      "-f",
      "concat",
      "-safe",
      "0",
      "-fflags",
      "+genpts",
      "-i",
      manifestName,
    ],
    needsConcat: true,
  };
}

export function buildFfmpegRemuxArgs(
  outputPath: string,
  outputFormat: OutputFormat,
  embeddedSubtitle: string | null,
  videoInputArgs: readonly string[],
  audioInputArgs: readonly string[],
): string[] {
  const hasSeparateAudio = audioInputArgs.length > 0;
  const subtitleInputIndex = hasSeparateAudio ? 2 : 1;

  return [
    ...videoInputArgs,
    ...audioInputArgs,
    ...(embeddedSubtitle ? ["-i", "subtitle.vtt"] : []),
    "-map",
    "0:v:0",
    "-map",
    hasSeparateAudio ? "1:a:0" : "0:a:0?",
    ...(embeddedSubtitle ? ["-map", `${subtitleInputIndex}:0`] : []),
    "-c:v",
    "copy",
    "-c:a",
    "copy",
    ...(embeddedSubtitle
      ? ["-c:s", "webvtt", "-disposition:s:0", "default"]
      : []),
    "-avoid_negative_ts",
    "make_zero",
    ...(outputFormat === "mp4" ? ["-movflags", "+faststart"] : []),
    outputPath,
  ];
}
