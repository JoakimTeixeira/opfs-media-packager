import { uniqueQualityOptions } from "./track-topic-stream-merge.ts";
import { mergeDetectedStreams } from "../lib/media/stream-collection.ts";
import { masterUrlForDetectedManifest } from "../lib/media/player-adapters.ts";
import type { ProbedStream, TabDetectionState } from "./types.ts";
import type {
  HlsMasterMetadata,
  VideoQualityOption,
} from "../lib/media/hls-master.ts";

interface QualityRefreshDependencies {
  readonly getState: (tabId: number) => Promise<TabDetectionState>;
  readonly inspectAuthorizedManifest: (
    url: string,
    sourceUrl: string,
    ruleId: number,
    tabId: number,
  ) => Promise<{
    readonly manifestUrl: string;
    readonly metadata: HlsMasterMetadata;
  }>;
  readonly mediaAuthorizationRuleId: number;
  readonly findAvailableQualityOptions: (
    manifestUrl: string,
    sourceUrl: string,
  ) => Promise<readonly VideoQualityOption[]>;
  readonly enqueueDetection: <Value>(
    task: () => Promise<Value>,
  ) => Promise<Value>;
  readonly setState: (tabId: number, state: TabDetectionState) => Promise<void>;
}

export function createQualityRefreshService({
  getState,
  inspectAuthorizedManifest,
  mediaAuthorizationRuleId,
  findAvailableQualityOptions,
  enqueueDetection,
  setState,
}: QualityRefreshDependencies) {
  async function refreshStoredQualityOptions(
    tabId: number,
  ): Promise<TabDetectionState> {
    const state = await getState(tabId);

    const streams = await Promise.all(
      state.streams.map(async (stream): Promise<ProbedStream> => {
        const adjacentMaster = masterUrlForDetectedManifest(stream.url);
        const missingQualities = stream.qualityOptions.length === 0;

        if (
          !missingQualities &&
          (!adjacentMaster || adjacentMaster === stream.url)
        ) {
          return stream;
        }

        const sourceUrl = state.pageUrl || stream.sourceUrl;

        try {
          const { manifestUrl, metadata } = await inspectAuthorizedManifest(
            stream.url,
            sourceUrl,
            mediaAuthorizationRuleId,
            tabId,
          );

          const probedOptions =
            metadata.isMaster && metadata.qualityOptions.length
              ? []
              : await findAvailableQualityOptions(manifestUrl, sourceUrl);

          const nextOptions = uniqueQualityOptions([
            ...metadata.qualityOptions,
            ...stream.qualityOptions,
            ...probedOptions,
          ]);

          if (
            !metadata.isMaster &&
            nextOptions.length === stream.qualityOptions.length
          ) {
            return stream;
          }

          return {
            ...stream,
            url: metadata.isMaster ? manifestUrl : stream.url,
            kind: metadata.isMaster ? "master" : stream.kind,
            qualityOptions: nextOptions,
            subtitles: [...stream.subtitles, ...metadata.subtitles].filter(
              (track, index, all) =>
                all.findIndex((item) => item.url === track.url) === index,
            ),
          };
        } catch {
          return stream;
        }
      }),
    );

    const mergedStreams = mergeDetectedStreams(streams);

    if (
      streams.every((stream, index) => stream === state.streams[index]) &&
      mergedStreams.length === state.streams.length
    ) {
      return state;
    }

    return persistRefreshedStreams(tabId, state, mergedStreams);
  }

  /** Applies delayed popup enrichment only while the same stream snapshot is current. */
  async function persistRefreshedStreams(
    tabId: number,
    snapshot: TabDetectionState,
    streams: readonly ProbedStream[],
  ): Promise<TabDetectionState> {
    return enqueueDetection(async () => {
      const current = await getState(tabId);

      if (
        current.pageUrl !== snapshot.pageUrl ||
        JSON.stringify(current.streams) !== JSON.stringify(snapshot.streams)
      ) {
        return current;
      }

      const updated = { ...current, streams: [...streams] };

      await setState(tabId, updated);

      return updated;
    });
  }

  return Object.freeze({
    refreshStoredQualityOptions,
    persistRefreshedStreams,
  });
}
