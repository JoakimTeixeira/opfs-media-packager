import type { UsableTrackTopic } from "../lib/track/track-plan.ts";
import type { ExternalRecord } from "../lib/security/external-values.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";

export type TimerHandle = ReturnType<typeof setTimeout>;

export type TrackTopic = UsableTrackTopic;

export type RuntimeMessageResponse = (response?: unknown) => void;

export type RuntimeMessageHandler = (
  message: ExternalRecord,
  sender: chrome.runtime.MessageSender,
  sendResponse: RuntimeMessageResponse,
) => boolean | void;

export interface SubtitleTrack {
  readonly url: string;
  readonly language: string;
  readonly label: string;
}

export type SubtitleCandidate =
  | string
  | {
      readonly url?: unknown;
      readonly webvtt_file_url?: unknown;
      readonly transcript_url?: unknown;
      readonly transcript?: unknown;
      readonly language?: unknown;
      readonly label?: unknown;
    };

export interface TopicExtraVideo {
  readonly key: string;
  readonly url: string;
  readonly host: string;
  readonly title: string;
  readonly sourceUrl: string;
  readonly embedUrl?: string;
  readonly kind: "master" | "media" | "direct";
  readonly qualityOptions: readonly VideoQualityOption[];
  readonly subtitles: readonly SubtitleTrack[];
}

export interface ProbedStream extends TopicExtraVideo {
  readonly detectedAt: number;
  readonly folderPath?: readonly string[];
  readonly topicIndex?: number;
  readonly linkedTitle?: string;
  readonly primaryVideoTitle?: string;
  readonly extraVideos?: readonly TopicExtraVideo[];
  readonly documents?: TopicCompanionDocuments;
}

export type ProbeStreamFactory = (
  mediaUrl: string,
  sourceUrl: string,
  subtitles: readonly SubtitleCandidate[],
  ruleId: number,
  title: string,
  tabId: number,
) => Promise<ProbedStream | null>;

export interface StoreDiscoveredTopicOptions {
  readonly appendDistinctVideo?: boolean;
  readonly linkedPostMode?: boolean;
  readonly rejectDuplicateFromOtherTopic?: boolean;
}

export interface TrackProbeTopicStorage {
  readonly incrementCheckedTopicCount: (
    scanId: string,
  ) => Promise<TrackScan | null>;
  readonly storeDiscoveredTopic: (
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    options?: StoreDiscoveredTopicOptions,
  ) => Promise<void>;
  readonly storeDiscoveredTopicAndAdvance: (
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    options?: StoreDiscoveredTopicOptions,
  ) => Promise<void>;
  readonly documentsOnlyStream: (
    topicIndex: number,
    sourceUrl: string,
    documents: TopicCompanionDocuments,
    linkedTitle?: string,
  ) => ProbedStream;
}

export interface DiscoveredTopicStream extends ProbedStream {
  readonly folderPath: readonly string[];
  readonly topicIndex: number;
}

export interface StoredStreamRecord extends ProbedStream {
  readonly variants?: readonly VideoQualityOption[];
}

export interface TabDetectionState {
  pageUrl: string;
  streams: ProbedStream[];
  subtitles: SubtitleTrack[];
  documents?: TopicCompanionDocuments;
}

export interface TrackScan {
  readonly id: string;
  readonly title: string;
  readonly topics: readonly TrackTopic[];
  readonly discovered: readonly DiscoveredTopicStream[];
  readonly nextTopicIndex: number;
  readonly currentTopicIndex: number | null;
  readonly status: "scanning" | "ready";
  readonly rateLimited?: boolean;
  readonly sourceTabId?: number | null;
  readonly trackUrl?: string;
  readonly startedAt: number;
}

export interface TrackStreamSignal {
  readonly url?: unknown;
  readonly mediaUrl?: unknown;
  readonly embedUrl?: unknown;
  readonly subtitles?: readonly SubtitleCandidate[];
  readonly linkedTitle?: unknown;
  readonly sourceUrl?: unknown;
  readonly documents?: unknown;
  readonly supplementaryStreams?: readonly TrackStreamSignal[];
}

export interface PageMediaResponse {
  readonly status: number;
  readonly body: string;
}

export interface PendingPageMediaRequest {
  readonly resolve: (value: PageMediaResponse) => void;
  readonly reject: (reason?: unknown) => void;
  readonly timeout: TimerHandle;
  readonly tabId: number;
}

export interface SupplementaryProbeJob {
  readonly rawUrl: string;
  readonly embedUrl?: string;
  readonly subtitles: readonly SubtitleCandidate[];
  readonly linkedTitle: string;
  readonly sourceUrl: string;
  readonly documents?: TopicCompanionDocuments;
}

export interface ProbeJob {
  readonly topicIndex: number;
  readonly rawUrl: string;
  readonly embedUrl?: string;
  readonly subtitles: readonly SubtitleCandidate[];
  readonly linkedTitle: string;
  readonly sourceUrl: string;
  readonly documents?: TopicCompanionDocuments;
  readonly partial?: boolean;
  readonly supplementaryStreams?: readonly SupplementaryProbeJob[];
}

export interface ActiveHeadlessProbe {
  readonly scanId: string;
  readonly tabId: number;
  readonly frameId: number;
  timeout: TimerHandle | null;
  readonly onTopic: (
    topicIndex: number,
    stream: TrackStreamSignal | null,
    partial?: boolean,
  ) => void;
  readonly onDone: (
    unresolvedIndices: readonly unknown[],
    unresolvedLinks?: ExternalRecord,
    rateLimited?: boolean,
    unresolvedLinkLists?: ExternalRecord,
  ) => void;
}

export interface TrackProbeAttemptResult {
  readonly ok: boolean;
  readonly needsInject: boolean;
  readonly rateLimited: boolean;
  readonly unresolvedIndices: number[];
  readonly unresolvedLinks: Record<string, string>;
  readonly unresolvedLinkLists: Record<string, readonly string[]>;
}

export interface TrackProbeResult {
  readonly ok: boolean;
  readonly rateLimited: boolean;
  readonly unresolvedIndices: number[];
  readonly unresolvedLinks: Record<string, string>;
  readonly unresolvedLinkLists: Record<string, readonly string[]>;
}

export interface PendingHiddenFrame {
  readonly tabId: number;
  readonly origin: string;
  readonly resolve: (frameId: number | null) => void;
}

export interface HiddenFrameProbe {
  readonly scanId: string;
  readonly topicIndex: number;
  readonly sourceUrl: string;
  readonly topicTitle: string;
  readonly ruleId: number;
  readonly onStream: (stream: ProbedStream) => void;
  readonly onSubtitles: (tracks: readonly SubtitleTrack[]) => void;
}

export interface HiddenFrameHandle {
  readonly probeId: string;
  readonly frameId: number;
}

export interface HiddenFrameTopicOutcome {
  readonly captured: boolean;
  readonly streamKey: string;
  readonly linkedUrl?: string;
}

export interface LinkedTopicVideoProbeOptions {
  readonly scanId: string;
  readonly sourceTabId: number;
  readonly sourceOrigin: string;
  readonly topicIndex: number;
  readonly item: TrackTopic;
  readonly previousStreamKey: string;
  readonly deferCountChecked?: boolean;
  readonly appendDistinctVideo?: boolean;
  readonly linkedPostMode?: boolean;
}

export interface LinkedTopicVideosProbeOptions extends LinkedTopicVideoProbeOptions {
  readonly linkedUrls: readonly string[];
  readonly deferFinalCount?: boolean;
}

export interface LinkedTopicVideosProbeResult {
  readonly crossOriginUrl: string;
  readonly lastStreamKey: string;
}

export type ProbeLinkedTopicVideo = (
  options: LinkedTopicVideoProbeOptions & { readonly linkedUrl: string },
) => Promise<HiddenFrameTopicOutcome>;

export type ProbeLinkedTopicVideos = (
  options: LinkedTopicVideosProbeOptions,
) => Promise<LinkedTopicVideosProbeResult>;

export type ResolveTopicLinkedUrls = (
  links: Readonly<Record<string, string>>,
  lists: Readonly<Record<string, readonly string[]>>,
  topicIndex: number,
  parentUrl?: string,
) => readonly string[];

export interface HiddenFrameObservationOptions {
  readonly scanId: string;
  readonly sourceTabId: number;
  readonly frameId: number;
  readonly topicIndex: number;
  readonly item: TrackTopic;
  readonly targetUrl: string;
  readonly isLinkedVideo: boolean;
  readonly previousStreamKey: string;
  readonly excludedStreamKeys?: ReadonlySet<string>;
  readonly initialTimeoutMs?: number;
  readonly deferCountChecked?: boolean;
  readonly appendDistinctVideo?: boolean;
  readonly linkedPostMode?: boolean;
}

export interface FinalizeHiddenFrameContext extends HiddenFrameObservationOptions {
  readonly slotRuleId: number;
  readonly capturedStream: ProbedStream | null;
  readonly subtitles: readonly SubtitleTrack[];
}

export interface OpenHiddenIframeOptions {
  readonly scanId: string;
  readonly sourceTabId: number;
  readonly topicIndex: number;
  readonly item: TrackTopic;
  readonly targetUrl: string;
  readonly isLinkedVideo: boolean;
  readonly navigateSidebar?: boolean;
  readonly previousStreamKey?: string;
  readonly deferCountChecked?: boolean;
  readonly appendDistinctVideo?: boolean;
  readonly linkedPostMode?: boolean;
}

export interface StepSidebarTopicInput {
  readonly scanId: string;
  readonly sourceTabId: number;
  readonly sourceOrigin: string;
  readonly primaryFrame: HiddenFrameHandle;
  readonly topicIndex: number;
  readonly item: TrackTopic;
  readonly linkedUrls: readonly string[];
  readonly previousStreamKey: string;
}

export interface StepSidebarTopicsContext {
  readonly scanId: string;
  readonly sourceTabId: number;
  readonly sourceOrigin: string;
  readonly scan: TrackScan;
  readonly primaryFrame: HiddenFrameHandle;
  readonly topicIndices: readonly number[];
  readonly unresolvedLinks: Readonly<Record<string, string>>;
  readonly unresolvedLinkLists: Readonly<Record<string, readonly string[]>>;
  readonly initialStreamKey: string;
}

export interface ParallelHiddenIframeContext {
  readonly scanId: string;
  readonly sourceTabId: number;
  readonly scan: TrackScan;
  readonly topicIndices: readonly number[];
  readonly unresolvedLinks: Readonly<Record<string, string>>;
  readonly unresolvedLinkLists: Readonly<Record<string, readonly string[]>>;
}

export interface HiddenIframeScanResult {
  readonly remaining: number[];
  readonly unresolvedLinks: Record<string, string>;
  readonly rateLimited?: boolean;
}

export interface WorkerTabProbe {
  readonly scanId: string;
  readonly workerWindowId: number | null;
  readonly trackUrl: string;
  readonly unresolvedLinks: Record<string, string>;
  readonly queue: readonly number[];
  readonly queuePos: number;
  readonly topicIndex: number;
  readonly navigationIndex: number | null;
  readonly topicTitle: string;
  readonly topicSection: string;
  readonly linkedTitle: string;
  readonly navigated: boolean;
  readonly navigationStarted: boolean;
  readonly followedLinkedVideo: boolean;
  readonly previousStreamKey: string;
  readonly lastStreamKey: string;
  readonly streamCaptured: boolean;
  readonly hasSubtitles: boolean;
  readonly pendingSubtitles: readonly SubtitleTrack[];
  readonly triedApiEscalation: boolean;
  readonly fanoutStarted: boolean;
  readonly isSidebarButtons: boolean;
}
