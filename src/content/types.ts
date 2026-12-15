import type { ExternalValue } from "../lib/security/external-values.ts";

export interface PendingTrackProbe {
  readonly ackTimer: ReturnType<typeof setTimeout>;
  ackDone: boolean;
  readonly sendResponse: (response: ExternalValue) => void;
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
  readonly type?: ExternalValue;
  readonly probeId?: ExternalValue;
  readonly url?: ExternalValue;
  readonly requestId?: ExternalValue;
  readonly items?: ExternalValue;
  readonly responseType?: ExternalValue;
  readonly topicIndex?: ExternalValue;
  readonly topicTitle?: ExternalValue;
  readonly topicSection?: ExternalValue;
}

export interface WindowBridgeMessage {
  readonly source?: ExternalValue;
  readonly type?: ExternalValue;
  readonly requestId?: ExternalValue;
  readonly response?: ExternalValue;
  readonly topicIndex?: ExternalValue;
  readonly stream?: ExternalValue;
  readonly partial?: ExternalValue;
  readonly unresolvedIndices?: ExternalValue;
  readonly unresolvedLinks?: ExternalValue;
  readonly unresolvedLinkLists?: ExternalValue;
  readonly tracks?: ExternalValue;
  readonly rateLimited?: ExternalValue;
  readonly outline?: ExternalValue;
  readonly documents?: ExternalValue;
  readonly pageUrl?: ExternalValue;
}

export type RuntimeMessageHandler = (
  message: RuntimeMessage,
  sendResponse: (response: ExternalValue) => void,
) => boolean | void;
