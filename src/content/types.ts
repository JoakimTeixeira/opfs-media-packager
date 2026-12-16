

export interface PendingTrackProbe {
  readonly ackTimer: ReturnType<typeof setTimeout>;
  ackDone: boolean;
  readonly sendResponse: (response: unknown) => void;
}

export interface PageSubtitleTrack {
  readonly url: string;
  readonly language: string;
  readonly label: string;
}

export interface ButtonSidebarTopic {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly section: string;
  readonly navigationIndex: number;
}

export interface SidebarTopicEntry {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly sectionKey: string;
  readonly sectionTitle: string;
  readonly navigationIndex?: number;
}

export interface SidebarSectionAccumulator {
  readonly number: number;
  title: string;
  titled: boolean;
  count: number;
}

export interface LinkedVideoCandidate {
  readonly url: string;
  readonly score: number;
  readonly title: string;
}

export type LinkedVideoResult =
  | { readonly ok: false }
  | { readonly ok: true; readonly url: string; readonly title?: string }
  | { readonly ok: true; readonly clicked: true; readonly title: string };

export interface SidebarClickResult {
  readonly ok: boolean;
  readonly alreadyActive?: boolean;
}

export interface RuntimeMessage {
  readonly type?: unknown;
  readonly probeId?: unknown;
  readonly url?: unknown;
  readonly requestId?: unknown;
  readonly items?: unknown;
  readonly responseType?: unknown;
  readonly topicIndex?: unknown;
  readonly topicTitle?: unknown;
  readonly topicSection?: unknown;
}

export interface WindowBridgeMessage {
  readonly source?: unknown;
  readonly type?: unknown;
  readonly requestId?: unknown;
  readonly response?: unknown;
  readonly topicIndex?: unknown;
  readonly stream?: unknown;
  readonly partial?: unknown;
  readonly unresolvedIndices?: unknown;
  readonly unresolvedLinks?: unknown;
  readonly unresolvedLinkLists?: unknown;
  readonly tracks?: unknown;
  readonly rateLimited?: unknown;
  readonly outline?: unknown;
  readonly documents?: unknown;
  readonly pageUrl?: unknown;
}

export type RuntimeMessageHandler = (
  message: RuntimeMessage,
  sendResponse: (response: unknown) => void,
) => boolean | void;
