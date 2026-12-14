import type { FFmpeg } from "../../vendor/ffmpeg/classes.js";
import type { OutputFormat } from "../lib/downloads/download-preferences.ts";

export interface AttachedFfmpeg {
  readonly ffmpeg: FFmpeg;
  readonly stopFfmpeg: () => void;
}

export type CreateAttachedFfmpeg = (
  outputFormat: OutputFormat,
  totalDurationSeconds: number,
  signal: AbortSignal,
) => Promise<AttachedFfmpeg>;

export interface FfmpegRemuxOptions {
  readonly ffmpeg: FFmpeg;
  readonly partPaths: readonly string[];
  readonly audioPartPaths?: readonly string[];
  readonly outputPath: string;
  readonly outputFormat: OutputFormat;
  readonly embeddedSubtitle: string | null;
  readonly signal: AbortSignal;
}

export type RunFfmpegConcatRemux = (
  options: FfmpegRemuxOptions,
) => Promise<number>;
