import type { FFmpeg } from "../../vendor/ffmpeg/classes.js";
import {
  buildConcatManifest,
  parseFfmpegProgressLine,
} from "../lib/downloads/large-file-remux.ts";
import type { OutputFormat } from "../lib/downloads/download-preferences.ts";
import { buildFfmpegRemuxArgs, buildInputArgs } from "./remux-arguments.ts";
import type {
  CreateAttachedFfmpeg,
  RunFfmpegConcatRemux,
} from "./remux-types.ts";

const PROGRESS_STATUS_UPDATE_INTERVAL_MS = 350;

interface RemuxEngineDependencies {
  readonly setStatus: (message: string, details?: string) => void;
  readonly createFfmpeg: (signal: AbortSignal) => Promise<FFmpeg>;
}

export function createRemuxEngine({
  setStatus,
  createFfmpeg,
}: RemuxEngineDependencies): {
  readonly attachFfmpegProgressStatus: (
    ffmpeg: FFmpeg,
    outputFormat: OutputFormat,
    totalDurationSeconds: number,
  ) => void;
  readonly runFfmpegConcatRemux: RunFfmpegConcatRemux;
  readonly createAttachedFfmpeg: CreateAttachedFfmpeg;
} {
  const attachFfmpegProgressStatus = (
    ffmpeg: FFmpeg,
    outputFormat: OutputFormat,
    totalDurationSeconds: number,
  ): void => {
    const progressState: { lastUpdateAt: number; faststart: boolean } = {
      lastUpdateAt: 0,
      faststart: false,
    };

    ffmpeg.on("log", ({ message: logMessage }) => {
      const parsed = parseFfmpegProgressLine(logMessage, totalDurationSeconds);

      if (!parsed) {
        return;
      }

      if (parsed.phase === "faststart") {
        if (progressState.faststart) {
          return;
        }

        progressState.faststart = true;

        setStatus(
          `Finalizing ${outputFormat.toUpperCase()}…`,
          "Moving video index to the start for instant playback…",
        );

        return;
      }

      const now = Date.now();

      if (
        progressState.faststart ||
        now - progressState.lastUpdateAt < PROGRESS_STATUS_UPDATE_INTERVAL_MS
      ) {
        return;
      }

      progressState.lastUpdateAt = now;

      setStatus(
        `Creating a standard ${outputFormat.toUpperCase()}…`,
        parsed.percent === null
          ? "FFmpeg is copying H.264/AAC streams without re-encoding…"
          : `FFmpeg is copying H.264/AAC streams without re-encoding… ${parsed.percent}%`,
      );
    });
  };

  const runFfmpegConcatRemux = async ({
    ffmpeg,
    partPaths,
    audioPartPaths = [],
    outputPath,
    outputFormat,
    embeddedSubtitle,
    signal,
  }: {
    readonly ffmpeg: FFmpeg;
    readonly partPaths: readonly string[];
    readonly audioPartPaths?: readonly string[];
    readonly outputPath: string;
    readonly outputFormat: OutputFormat;
    readonly embeddedSubtitle: string | null;
    readonly signal: AbortSignal;
  }): Promise<number> => {
    setStatus(
      `Creating a standard ${outputFormat.toUpperCase()}…`,
      "FFmpeg is copying H.264/AAC streams without re-encoding…",
    );

    const videoInput = buildInputArgs(partPaths, "segments.txt");

    if (videoInput.needsConcat) {
      const concatList = buildConcatManifest(partPaths);

      await ffmpeg.writeFile(
        "segments.txt",
        new TextEncoder().encode(concatList),
        { signal },
      );
    }

    const audioInput = audioPartPaths.length
      ? buildInputArgs(audioPartPaths, "audio-segments.txt")
      : { args: [], needsConcat: false };

    if (audioInput.needsConcat) {
      const audioConcatList = buildConcatManifest(audioPartPaths);

      await ffmpeg.writeFile(
        "audio-segments.txt",
        new TextEncoder().encode(audioConcatList),
        { signal },
      );
    }

    if (embeddedSubtitle) {
      await ffmpeg.writeFile(
        "subtitle.vtt",
        new TextEncoder().encode(embeddedSubtitle),
        { signal },
      );
    }

    return ffmpeg.exec(
      buildFfmpegRemuxArgs(
        outputPath,
        outputFormat,
        embeddedSubtitle,
        videoInput.args,
        audioInput.args,
      ),
      -1,
      { signal },
    );
  };

  const createAttachedFfmpeg = async (
    outputFormat: OutputFormat,
    totalDurationSeconds: number,
    signal: AbortSignal,
  ): Promise<{ readonly ffmpeg: FFmpeg; readonly stopFfmpeg: () => void }> => {
    setStatus(
      "Loading the MP4 engine…",
      "Preparing lossless FFmpeg remuxing (one-time 32 MB engine load)…",
    );

    const ffmpeg = await createFfmpeg(signal);
    const stopFfmpeg = (): void => ffmpeg.terminate();

    signal.addEventListener("abort", stopFfmpeg, { once: true });
    attachFfmpegProgressStatus(ffmpeg, outputFormat, totalDurationSeconds);

    return { ffmpeg, stopFfmpeg };
  };

  return {
    attachFfmpegProgressStatus,
    runFfmpegConcatRemux,
    createAttachedFfmpeg,
  };
}
