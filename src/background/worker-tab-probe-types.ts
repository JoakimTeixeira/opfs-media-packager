import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import type {
  ProbedStream,
  SubtitleCandidate,
  SubtitleTrack,
  TrackProbeResult,
  TrackScan,
  WorkerTabProbe,
} from "./types.ts";

export interface WorkerTabProbeDependencies {
  readonly activeScanWorkerTabs: Map<string, Set<number>>;
  readonly workerTabConcurrency: number;
  readonly getTabProbe: (tabId: number) => Promise<WorkerTabProbe | null>;
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly clearWorkerEarlyAdvance: (tabId: number) => void;
  readonly closeWorker: (
    tabId: number,
    windowId: number | null,
  ) => Promise<void>;
  readonly tryFollowLinkedVideoInWorker: (
    tabId: number,
    probe: WorkerTabProbe,
  ) => Promise<boolean>;
  readonly incrementCheckedTopicCount: (
    scanId: string,
  ) => Promise<TrackScan | null>;
  readonly finishWorkerTab: (
    scanId: string,
    tabId: number,
    windowId: number | null,
  ) => Promise<boolean>;
  readonly markTrackScanReady: (scanId: string) => Promise<TrackScan | null>;
  readonly dispatchNextWorkerStep: (
    tabId: number,
    probe: WorkerTabProbe,
    topic: TrackScan["topics"][number],
    linkedUrl: string | null,
    returningFromLinkedPage: boolean,
  ) => Promise<void>;
  readonly resolveExtraSubtitle: (
    track: SubtitleCandidate,
    sourceUrl: string,
    topicTitle: string,
    tabId: number,
  ) => Promise<SubtitleTrack | null>;
  readonly storeProbeSubtitles: (
    tabId: number,
    tracks: readonly SubtitleTrack[],
  ) => Promise<void>;
  readonly extractFrameDocuments: (
    tabId: number,
  ) => Promise<TopicCompanionDocuments | undefined>;
  readonly storeDiscoveredTopic: (
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    countChecked?: boolean,
    options?: { readonly rejectDuplicateFromOtherTopic?: boolean },
  ) => Promise<void>;
  readonly documentsOnlyStream: (
    topicIndex: number,
    sourceUrl: string,
    documents: TopicCompanionDocuments,
    linkedTitle?: string,
  ) => ProbedStream;
  readonly probeTrackTopicsInTab: (
    scanId: string,
    tabId: number,
    topicIndices: readonly number[],
  ) => Promise<TrackProbeResult>;
  readonly isPresent: <Value>(
    value: Value | null | undefined,
  ) => value is Value;
}
