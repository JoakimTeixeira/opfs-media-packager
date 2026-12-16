import type { MediaManifestAnalysis, MediaSegment } from "../hls-parser.ts";
import { shouldSplitDiscontinuityPart } from "../lib/downloads/large-file-remux.ts";
import type { FetchOrderedSegmentGroups } from "./segment-types.ts";

const MEDIA_PART_FILE_INDEX_WIDTH = 6;

interface FfmpegFileWriter {
  readonly writeFile: (
    filename: string,
    contents: Uint8Array,
    options: { readonly signal: AbortSignal },
  ) => Promise<boolean>;
}

interface MediaSegmentWriterDependencies {
  readonly progress: HTMLProgressElement;
  readonly fetchSegment: (
    segment: MediaSegment,
    signal: AbortSignal,
  ) => Promise<Uint8Array>;
  readonly fetchOrderedSegmentGroups: FetchOrderedSegmentGroups;
  readonly writeSegmentsToOpfs: (
    directory: FileSystemDirectoryHandle,
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
  ) => Promise<string[]>;
  readonly updateResourceProgress: (
    completedUnits: number,
    totalUnits: number,
  ) => void;
}

export function createMediaSegmentWriter({
  progress,
  fetchSegment,
  fetchOrderedSegmentGroups,
  writeSegmentsToOpfs,
  updateResourceProgress,
}: MediaSegmentWriterDependencies): {
  readonly writeMediaStreamToOpfs: (
    directory: FileSystemDirectoryHandle,
    prefix: string,
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
    trackProgress: boolean,
  ) => Promise<string[]>;
  readonly writeMediaStreamToMemfs: (
    ffmpeg: FfmpegFileWriter,
    prefix: string,
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
    trackProgress: boolean,
  ) => Promise<string[]>;
} {
  const streamOrderedSegmentsWithDiscontinuities = async (
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
    trackProgress: boolean,
    onDiscontinuity: () => void | Promise<void>,
    onChunk: (chunk: Uint8Array) => void | Promise<void>,
  ): Promise<void> => {
    await fetchOrderedSegmentGroups(
      media,
      parallel,
      signal,
      async (segmentGroup, bytes, start) => {
        for (const [offset, chunk] of bytes.entries()) {
          const segment = segmentGroup[offset];

          if (
            shouldSplitDiscontinuityPart(
              Boolean(segment?.discontinuity),
              start + offset,
            )
          ) {
            await onDiscontinuity();
          }

          await onChunk(chunk);

          if (trackProgress) {
            progress.value = start + offset + 1;
            updateResourceProgress(progress.value, media.segments.length);
          }
        }
      },
    );
  };

  const writeMediaStreamToOpfs = async (
    directory: FileSystemDirectoryHandle,
    prefix: string,
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
    trackProgress: boolean,
  ): Promise<string[]> => {
    if (!media.map && prefix === "part") {
      return writeSegmentsToOpfs(directory, media, parallel, signal);
    }

    const initBytes = media.map
      ? await fetchSegment(
          { uri: media.map.uri, range: media.map.range },
          signal,
        )
      : null;

    const extension = media.map ? "mp4" : "ts";
    const partNames: string[] = [];

    const streamState: {
      partIndex: number;
      writable: FileSystemWritableFileStream | null;
    } = { partIndex: 0, writable: null };

    const openPart = async (): Promise<void> => {
      const name = `${prefix}-${String(streamState.partIndex).padStart(MEDIA_PART_FILE_INDEX_WIDTH, "0")}.${extension}`;
      const handle = await directory.getFileHandle(name, { create: true });

      streamState.writable = await handle.createWritable();
      partNames.push(name);
      streamState.partIndex += 1;

      if (initBytes) {
        await streamState.writable.write(new Uint8Array(initBytes));
      }
    };

    try {
      await openPart();

      await streamOrderedSegmentsWithDiscontinuities(
        media,
        parallel,
        signal,
        trackProgress,
        async () => {
          await streamState.writable?.close();
          streamState.writable = null;
          await openPart();
        },
        async (chunk) => {
          await streamState.writable?.write(new Uint8Array(chunk));
        },
      );

      await streamState.writable?.close();
      streamState.writable = null;

      return partNames;
    } catch (error) {
      await streamState.writable?.abort().catch(() => {});
      streamState.writable = null;
      throw error;
    }
  };

  const writeMediaStreamToMemfs = async (
    ffmpeg: FfmpegFileWriter,
    prefix: string,
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
    trackProgress: boolean,
  ): Promise<string[]> => {
    if (!media.map) {
      const segmentPartPaths: string[] = [];

      await fetchOrderedSegmentGroups(
        media,
        parallel,
        signal,
        async (_segmentGroup, bytes, start) => {
          for (const [offset, chunk] of bytes.entries()) {
            const partName = `${prefix}-${String(start + offset + 1).padStart(MEDIA_PART_FILE_INDEX_WIDTH, "0")}.ts`;

            await ffmpeg.writeFile(partName, chunk, { signal });
            segmentPartPaths.push(partName);

            if (trackProgress) {
              progress.value = start + offset + 1;
              updateResourceProgress(progress.value, media.segments.length);
            }
          }
        },
      );

      return segmentPartPaths;
    }

    const initBytes = await fetchSegment(
      { uri: media.map.uri, range: media.map.range },
      signal,
    );

    const partChunks: Uint8Array[][] = [[initBytes]];

    await streamOrderedSegmentsWithDiscontinuities(
      media,
      parallel,
      signal,
      trackProgress,
      () => {
        partChunks.push([initBytes]);
      },
      (chunk) => {
        partChunks.at(-1)?.push(chunk);
      },
    );

    const partPaths: string[] = [];

    for (const [partIndex, chunks] of partChunks.entries()) {
      const totalLength = chunks.reduce(
        (sum, item) => sum + item.byteLength,
        0,
      );

      const merged = new Uint8Array(totalLength);
      const offsetState = { byteOffset: 0 };

      for (const chunk of chunks) {
        merged.set(chunk, offsetState.byteOffset);
        offsetState.byteOffset += chunk.byteLength;
      }

      const partName = `${prefix}-${String(partIndex).padStart(MEDIA_PART_FILE_INDEX_WIDTH, "0")}.mp4`;

      await ffmpeg.writeFile(partName, merged, { signal });
      partPaths.push(partName);
    }

    return partPaths;
  };

  return { writeMediaStreamToOpfs, writeMediaStreamToMemfs };
}
