import type { TrackTopicDownload } from "./track-download-types.ts";
import type { TrackResourceStatus } from "../lib/downloads/track-resources.ts";

export interface NonvideoTopicDownloadState {
  trackDownloadCancelled: boolean;
  trackFolderSegments: readonly string[];
  sourceTabId: number | null;
  sourcePageUrl: string;
  currentTrackTopicOrder: number;
  currentTrackResourceId: string | null;
  controller: AbortController | null;
}

export interface NonvideoTopicSubtitleDependencies {
  readonly appState: Pick<
    NonvideoTopicDownloadState,
    "trackDownloadCancelled" | "currentTrackResourceId" | "controller"
  >;
  readonly setTrackResourceProgress: (
    resourceId: string | null,
    status: TrackResourceStatus,
    percentage: number,
    detail?: string,
  ) => void;
  readonly setBusy: (busy: boolean, downloadActive?: boolean) => void;
  readonly withDownloadTabKeepAlive: <T>(
    operation: () => Promise<T>,
  ) => Promise<T>;
  readonly setStatus: (message: string, details?: string) => void;
  readonly currentDownloadSubfolder: () => string;
  readonly isAlreadyDownloadedFile: (filename: string) => boolean;
  readonly subtitleText: (
    track: NonNullable<TrackTopicDownload["subtitles"]>[number],
    signal: AbortSignal,
  ) => Promise<string>;
  readonly saveBrowserDownload: (
    contents: Blob | Uint8Array | string,
    outputName: string,
    type: string,
    signal?: AbortSignal,
  ) => Promise<string>;
}
