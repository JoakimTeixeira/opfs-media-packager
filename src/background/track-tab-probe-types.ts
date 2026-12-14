import type {
  ActiveHeadlessProbe,
  ProbeStreamFactory,
  TrackProbeTopicStorage,
  TrackScan,
} from "./types.ts";

export interface TrackTabProbeDependencies extends TrackProbeTopicStorage {
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly activeHeadlessProbes: Map<string, ActiveHeadlessProbe>;
  readonly buildProbedStream: ProbeStreamFactory;
  readonly resolveEmbedPlayerStream: ProbeStreamFactory;
  readonly inspectConcurrency: number;
  readonly mediaAuthorizationRuleId: number;
  readonly workerRuntime: { nextAuthorizationSlot: number };
  readonly ensureMainWorldProbeInjected: (tabId: number) => Promise<boolean>;
}
