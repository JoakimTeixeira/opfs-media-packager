import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";

export interface ProbeWindow extends Window {
  __opfsMediaPackagerProbeLoaded?: boolean;
}

export interface TrackedXMLHttpRequest extends XMLHttpRequest {
  __hlsDirectSaverUrl?: string;
  __hlsDirectSaverHeaders?: Record<string, string>;
}

export interface ProbeSubtitleTrack {
  readonly url: string;
  readonly language: string;
  readonly label: string;
}

export interface ProbedStream {
  readonly url: string;
  readonly mediaUrl: string;
  readonly embedUrl?: string;
  readonly subtitles: readonly ProbeSubtitleTrack[];
  readonly linkedTitle?: string;
  readonly sourceUrl?: string;
  readonly documents?: TopicCompanionDocuments;
  readonly linkedUrls?: readonly string[];
  readonly supplementaryStreams?: readonly ProbedStream[];
}

export interface KnownTopicEntry {
  readonly id: string;
  readonly sectionId: string;
  readonly sectionTitle: string;
  readonly title: string;
  readonly mediaUrl: string;
  readonly subtitles: readonly ProbeSubtitleTrack[];
}

export interface ApiTrackTemplate {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly withCredentials: boolean;
  readonly topicIdToken?: string;
}

export interface GenericTopicTemplate {
  readonly url: string;
  readonly topicId: string;
  readonly sectionId: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly withCredentials: boolean;
}

export interface ObservedState {
  apiTrackTemplate: ApiTrackTemplate | null;
  genericTopicTemplate: GenericTopicTemplate | null;
  spaceId: string;
  publishedSpaceOutlineFingerprint: string;
  scannedDomProps: boolean;
  scannedPerformanceResources: boolean;
  defaultApiEndpointFailed: boolean;
}

export interface SpaceMetadata {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly postType: string;
  readonly displayView: string;
}

export interface SpaceSectionOutline {
  readonly title: string;
  readonly sectionIds: readonly string[];
  readonly topics: readonly {
    readonly id: string;
    readonly url: string;
    readonly fileTitle: string;
    readonly folderPath: readonly string[];
  }[];
}

export interface CurrentPageOutlineTopic {
  readonly slug: string;
  readonly sectionId: string;
  readonly topicId: string;
  readonly title: string;
  readonly sectionTitle: string;
}

export interface SpacePostOutlineItem {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly url: string;
}

export interface SpacePostsState {
  spaceKey: string;
  spaceId: string;
  spaceSlug: string;
  trackTitle: string;
  listUrlTemplate: string;
  headers: Readonly<Record<string, string>>;
  withCredentials: boolean;
  nextPage: number;
  hasNextPage: boolean;
  loadingRemaining: boolean;
  eligible: boolean;
  readonly recordsByKey: Map<string, SpacePostOutlineItem>;
}

export interface ExtractedMedia {
  readonly mediaUrl: string;
  readonly subtitles: readonly ProbeSubtitleTrack[];
}

export interface PropsMediaAndTitle {
  readonly mediaUrl: string;
  readonly subtitles: readonly ProbeSubtitleTrack[];
  readonly title: string;
  readonly documents?: TopicCompanionDocuments | null;
}

export interface GenericPayloadOutcome {
  readonly payload: unknown;
  readonly rateLimited: boolean;
}

export interface LinkedTopicApiResult {
  readonly stream: ProbedStream | null;
  readonly rateLimited: boolean;
}

export interface LinkedHtmlResult {
  readonly stream: ProbedStream | null;
  readonly iframeUrl: string;
  readonly rateLimited: boolean;
}

export interface LinkedVideoResolution {
  readonly stream: ProbedStream | null;
  readonly fallbackUrl: string;
  readonly rateLimited: boolean;
}

export interface SupplementaryLinksResolution {
  readonly streams: readonly ProbedStream[];
  readonly unresolvedUrls: readonly string[];
  readonly rateLimited: boolean;
}

export interface DecodedEnvelopeResult {
  readonly validEnvelope: boolean;
  readonly stream: ProbedStream | null;
}

export interface ThrottleDecision {
  readonly shouldRetry: boolean;
  readonly cooldownMs: number;
}

export interface OriginFetchOutcome {
  readonly response: Response | null;
  readonly status: number;
  readonly rateLimited: boolean;
}

export interface ApiTrackAttempt {
  readonly ok: boolean;
  readonly status: number;
  readonly rateLimited?: boolean;
  readonly retry?: boolean;
  readonly stream: ProbedStream | null;
}

export interface HeadlessProbeResult {
  readonly checked: boolean;
  readonly stream: ProbedStream | null;
  readonly linkedUrl: string;
  readonly linkedUrls?: readonly string[];
  readonly rateLimited?: boolean;
}

export interface ProbeTopicInput {
  readonly topicIndex: number;
  readonly id: string;
  readonly title: string;
  readonly sectionTitle?: string;
  readonly url: string;
}

export interface TopicStackEntry {
  readonly node: unknown;
  readonly sectionId: string;
  readonly sectionTitle: string;
}

export interface PageMediaResponse {
  readonly status: number;
  readonly body: string;
}
