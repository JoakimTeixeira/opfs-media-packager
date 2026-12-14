import { mergeDetectedStreams } from "../lib/media/stream-collection.ts";
import {
  uniqueKnownSubtitleTracks,
  type KnownSubtitleTrack,
  type SubtitleTrackCandidate,
} from "../lib/subtitles/subtitle-tracks.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";
import type { DetectedStream } from "./types.ts";

export function subtitleChoices(
  stream: DetectedStream,
  pageSubtitles: readonly SubtitleTrackCandidate[] | undefined,
): KnownSubtitleTrack[] {
  return uniqueKnownSubtitleTracks(stream.subtitles || [], pageSubtitles || []);
}

export function uniqueStreams(
  streams: readonly DetectedStream[],
): DetectedStream[] {
  return mergeDetectedStreams(streams);
}

export function preferredQualityIndex(
  qualityOptions: readonly VideoQualityOption[],
  preference: string,
): number {
  const index = qualityOptions.findIndex(
    (qualityOption) => qualityOption.label === preference,
  );

  return index < 0 ? 0 : index;
}
