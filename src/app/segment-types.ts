import type { MediaManifestAnalysis, MediaSegment } from "../hls-parser.ts";

export type FetchOrderedSegmentGroups = (
  media: MediaManifestAnalysis,
  parallel: number,
  signal: AbortSignal,
  onGroup: (
    segmentGroup: readonly MediaSegment[],
    bytes: readonly Uint8Array[],
    start: number,
  ) => Promise<void>,
  startSegmentIndex?: number,
) => Promise<void>;
