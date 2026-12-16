import { FFmpeg } from "../../vendor/ffmpeg/classes.js";
import type { MediaManifestAnalysis, MediaSegment } from "../hls-parser.ts";
import { createMediaSegmentWriter } from "./media-segment-writer.ts";
import { createOpfsSegmentWriter } from "./opfs-segment-writer.ts";
import { createRemuxEngine } from "./remux-engine.ts";
import { createRemuxJobService } from "./remux-job.ts";
import {
  cleanupOpfsDirectory,
  tryOpenOpfsWorkspace,
} from "./opfs-workspace.ts";
import { reduceAdaptiveConcurrency } from "../lib/downloads/large-file-remux.ts";
import {
  clampConcurrency,
  orderedSegmentGroups,
} from "../lib/downloads/segments.ts";
import { formatBytes } from "../download-display.ts";
import { throwIfAborted } from "./document-batch-state.ts";

const FFMPEG_STARTUP_TIMEOUT_MS = 45_000;

async function createFfmpeg(signal: AbortSignal): Promise<FFmpeg> {
  const ffmpeg = new FFmpeg();

  const timeoutHolder: { id: ReturnType<typeof setTimeout> | null } = {
    id: null,
  };

  try {
    await Promise.race([
      ffmpeg.load({
        classWorkerURL: chrome.runtime.getURL("vendor/ffmpeg/worker.js"),
        coreURL: chrome.runtime.getURL("vendor/ffmpeg/ffmpeg-core.js"),
        wasmURL: chrome.runtime.getURL("vendor/ffmpeg/ffmpeg-core.wasm"),
      }),
      new Promise<never>((_, reject) => {
        timeoutHolder.id = setTimeout(() => {
          ffmpeg.terminate();
          reject(new Error("The MP4 engine took too long to start."));
        }, FFMPEG_STARTUP_TIMEOUT_MS);
      }),
      new Promise<never>((_, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            ffmpeg.terminate();
            reject(new DOMException("Download cancelled", "AbortError"));
          },
          { once: true },
        );
      }),
    ]);

    return ffmpeg;
  } catch (error) {
    ffmpeg.terminate();
    throw error;
  } finally {
    if (timeoutHolder.id !== null) {
      clearTimeout(timeoutHolder.id);
    }
  }
}

interface VideoPackagingPipelineDependencies {
  readonly appState: { activeOpfsJobDir: string | null };
  readonly progress: HTMLProgressElement;
  readonly fetchSegment: (
    segment: MediaSegment,
    signal: AbortSignal,
  ) => Promise<Uint8Array>;
  readonly fetchSegmentGroup: (
    segments: readonly MediaSegment[],
    signal: AbortSignal,
    onRateLimit: (status: number) => void,
  ) => Promise<readonly Uint8Array[]>;
  readonly setStatus: (message: string, details?: string) => void;
  readonly persistRun: (update: {
    readonly completedSegments?: number;
    readonly totalSegments?: number;
  }) => void;
  readonly updateResourceProgress: (completed: number, total: number) => void;
  readonly saveBrowserDownload: (
    contents: Blob | Uint8Array | string,
    outputName: string,
    type: string,
    signal?: AbortSignal,
  ) => Promise<string>;
}

export function createVideoPackagingPipeline({
  appState,
  progress,
  fetchSegment,
  fetchSegmentGroup,
  setStatus,
  persistRun,
  updateResourceProgress,
  saveBrowserDownload,
}: VideoPackagingPipelineDependencies) {
  async function fetchOrderedSegmentGroups(
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
    onGroup: (
      segmentGroup: readonly MediaSegment[],
      bytes: readonly Uint8Array[],
      start: number,
    ) => Promise<void>,
    startSegmentIndex = 0,
  ): Promise<void> {
    const loopState = {
      cursor: startSegmentIndex,
      effectiveParallel: clampConcurrency(parallel),
    };

    while (loopState.cursor < media.segments.length) {
      throwIfAborted(signal);
      const batchParallel = loopState.effectiveParallel;

      const [segmentGroup] = orderedSegmentGroups(
        media.segments.slice(
          loopState.cursor,
          loopState.cursor + batchParallel,
        ),
        batchParallel,
      );

      if (!segmentGroup?.length) {
        break;
      }

      const start = loopState.cursor;
      const batchState = { steppedDown: false };

      setStatus(
        "Fetching source segments…",
        `Segments ${start + 1}–${start + segmentGroup.length} of ${media.segments.length} · ${batchParallel} parallel`,
      );

      const bytes = await fetchSegmentGroup(segmentGroup, signal, (status) => {
        if (!batchState.steppedDown) {
          batchState.steppedDown = true;

          loopState.effectiveParallel = reduceAdaptiveConcurrency(
            loopState.effectiveParallel,
          );
        }

        setStatus(
          "Server busy — pausing briefly…",
          `HTTP ${status} on segments ${start + 1}–${start + segmentGroup.length} of ${media.segments.length} · retrying at ${loopState.effectiveParallel} parallel`,
        );
      });

      await onGroup(segmentGroup, bytes, start);
      loopState.cursor += segmentGroup.length;

      persistRun({
        completedSegments: progress.value,
        totalSegments: media.segments.length,
      });
    }
  }

  const { writeSegmentsToOpfs } = createOpfsSegmentWriter({
    progress,
    fetchOrderedSegmentGroups,
    updateResourceProgress,
    setStatus,
  });

  const { writeMediaStreamToOpfs, writeMediaStreamToMemfs } =
    createMediaSegmentWriter({
      progress,
      fetchSegment,
      fetchOrderedSegmentGroups,
      writeSegmentsToOpfs,
      updateResourceProgress,
    });

  const remuxEngine = createRemuxEngine({ setStatus, createFfmpeg });

  const { remuxSegmentsAndSave } = createRemuxJobService({
    setStatus,
    formatBytes,
    tryOpenOpfsWorkspace,
    cleanupOpfsDirectory,
    setActiveOpfsJobDirectory: (directoryName) => {
      appState.activeOpfsJobDir = directoryName;
    },
    writeMediaStreamToOpfs,
    writeMediaStreamToMemfs,
    createAttachedFfmpeg: remuxEngine.createAttachedFfmpeg,
    runFfmpegConcatRemux: remuxEngine.runFfmpegConcatRemux,
    saveBrowserDownload,
  });

  return Object.freeze({ remuxSegmentsAndSave });
}
