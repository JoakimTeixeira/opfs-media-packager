import type { MediaManifestAnalysis, MediaSegment } from "../hls-parser.ts";
import {
  checkpointPartSize,
  shouldSplitDiscontinuityPart,
  type OpfsCheckpointPart,
} from "../lib/downloads/large-file-remux.ts";
import {
  loadOpfsCheckpoint,
  openNextOpfsPart,
  sealCurrentOpfsPart,
  type OpfsPartWriterState,
} from "./opfs-checkpoint.ts";
import type { FetchOrderedSegmentGroups } from "./segment-types.ts";

interface OpfsSegmentWriterDependencies {
  readonly progress: HTMLProgressElement;
  readonly fetchOrderedSegmentGroups: FetchOrderedSegmentGroups;
  readonly updateResourceProgress: (
    completedUnits: number,
    totalUnits: number,
  ) => void;
  readonly setStatus: (message: string, details?: string) => void;
}

interface WriteGroupChunksInput {
  readonly directory: FileSystemDirectoryHandle;
  readonly totalSegments: number;
  readonly partLimit: number;
  readonly segmentGroup: readonly MediaSegment[];
  readonly bytes: readonly Uint8Array[];
  readonly start: number;
  readonly writerState: OpfsPartWriterState;
  readonly sealedParts: OpfsCheckpointPart[];
}

export function createOpfsSegmentWriter({
  progress,
  fetchOrderedSegmentGroups,
  updateResourceProgress,
  setStatus,
}: OpfsSegmentWriterDependencies): {
  readonly writeSegmentsToOpfs: (
    directory: FileSystemDirectoryHandle,
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
  ) => Promise<string[]>;
} {
  const writeGroupChunksToOpfs = async ({
    directory,
    totalSegments,
    partLimit,
    segmentGroup,
    bytes,
    start,
    writerState,
    sealedParts,
  }: WriteGroupChunksInput): Promise<void> => {
    for (const [offset, chunk] of bytes.entries()) {
      const segmentIndex = start + offset;

      const needsNewPart =
        !writerState.writable ||
        writerState.currentPartSegments >= partLimit ||
        shouldSplitDiscontinuityPart(
          Boolean(segmentGroup[offset]?.discontinuity),
          segmentIndex,
        );

      const writable = needsNewPart
        ? await openNextOpfsPart(
            directory,
            totalSegments,
            sealedParts,
            writerState,
          )
        : writerState.writable;

      if (writable) {
        try {
          await writable.write(chunk as BlobPart);
        } catch (writeError) {
          writerState.ioFailed = true;
          throw writeError;
        }

        writerState.currentPartSegments += 1;
      }

      progress.value = segmentIndex + 1;
      updateResourceProgress(progress.value, totalSegments);
    }
  };

  const writeSegmentsToOpfs = async (
    directory: FileSystemDirectoryHandle,
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
  ): Promise<string[]> => {
    const checkpoint = await loadOpfsCheckpoint(
      directory,
      media.segments.length,
    );

    const sealedParts: OpfsCheckpointPart[] = checkpoint
      ? [...checkpoint.parts]
      : [];

    const startSegmentIndex = checkpoint ? checkpoint.completedSegments : 0;
    const partLimit = checkpointPartSize(media.segments.length);

    const writerState: OpfsPartWriterState = {
      partIndex: sealedParts.length,
      currentPartName: "",
      currentHandle: null,
      writable: null,
      currentPartSegments: 0,
      ioFailed: false,
    };

    if (startSegmentIndex > 0) {
      progress.value = startSegmentIndex;
      updateResourceProgress(progress.value, progress.max);

      setStatus(
        "Resuming download…",
        `Resuming from segment ${startSegmentIndex + 1} of ${media.segments.length}…`,
      );
    }

    try {
      await fetchOrderedSegmentGroups(
        media,
        parallel,
        signal,
        (segmentGroup, bytes, start) =>
          writeGroupChunksToOpfs(
            {
              directory,
              totalSegments: media.segments.length,
              partLimit,
              segmentGroup,
              bytes,
              start,
              writerState,
              sealedParts,
            },
          ),
        startSegmentIndex,
      );

      await sealCurrentOpfsPart(
        directory,
        media.segments.length,
        sealedParts,
        writerState,
      );

      return sealedParts.map((part) => part.name);
    } catch (error) {
      if (!writerState.ioFailed && writerState.currentPartSegments > 0) {
        await sealCurrentOpfsPart(
          directory,
          media.segments.length,
          sealedParts,
          writerState,
        ).catch(() => {});
      }

      if (writerState.writable) {
        const partialName = writerState.currentPartName;

        await writerState.writable.abort().catch(() => {});
        writerState.writable = null;

        if (partialName) {
          await directory.removeEntry(partialName).catch(() => {});
        }
      }

      throw error;
    }
  };

  return { writeSegmentsToOpfs };
}
