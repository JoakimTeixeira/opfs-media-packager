import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import { type TopicCompanionDocuments } from "../../../../lib/materials/topic-assets.ts";

export const EXT_ID = "abcdefghijklmnopqrstuvwxzyabcdef";

export const EXT_ORIGIN = `chrome-extension://${EXT_ID}/`;

export const TRACK_ORIGIN = "https://training.example";

export interface MockTab {
  readonly id: number;
  readonly url: string;
  readonly windowId?: number;
  readonly title: string;
}

export interface MockTabCreateOptions {
  readonly url?: string;
  readonly windowId?: number;
  readonly title?: string;
  readonly active?: boolean;
}

export interface CreatedTabRecord extends MockTabCreateOptions {
  readonly id: number;
  readonly url: string;
}

export interface MockWindow {
  readonly id: number;
  readonly state: string;
  readonly tabs: readonly MockTab[];
}

export interface MockWindowCreateOptions {
  readonly url?: string;
  readonly state?: string;
  readonly type?: string;
  readonly focused?: boolean;
}

export interface CreatedWindowRecord extends MockWindowCreateOptions {
  readonly id: number;
  readonly tabId: number;
}

export interface ExecuteScriptDetails {
  readonly target: {
    readonly tabId: number;
    readonly frameIds?: readonly number[];
  };
  readonly files?: readonly string[];
  readonly world?: string;
}

export interface MessageSender {
  readonly id: string;
  readonly url?: string;
  readonly frameId?: number;
  readonly tab?: { readonly id: number };
}

export interface TabMessageOptions {
  readonly frameId?: number;
}

export interface RecordedTabMessage {
  readonly tabId: number;
  readonly message: Record<string, ExternalValue>;
  readonly options: TabMessageOptions;
}

export interface RecordedFetchCall {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

export interface WebRequestDetails {
  readonly tabId: number;
  readonly frameId: number;
  readonly parentFrameId: number;
  readonly statusCode: number;
  readonly url: string;
}

export interface ApiTopic {
  readonly id: string;
  readonly url: string;
  readonly fileTitle: string;
  readonly folderPath: readonly string[];
  readonly navigationIndex?: number;
}

export interface ProbeTopicTarget {
  readonly topicIndex: number;
  readonly id?: string;
  readonly url?: string;
}

export interface DiscoveredSubtitle {
  readonly url: string;
  readonly language: string;
  readonly label: string;
}

export interface DiscoveredQualityOption {
  readonly url: string;
  readonly label: string;
}

export interface DiscoveredTopic {
  readonly topicIndex: number;
  readonly title: string;
  readonly url: string;
  readonly kind?: string;
  readonly qualityOptions?: readonly DiscoveredQualityOption[];
  readonly subtitles: readonly DiscoveredSubtitle[];
  readonly primaryVideoTitle?: string;
  readonly extraVideos?: readonly {
    readonly title: string;
    readonly url: string;
    readonly kind?: string;
  }[];
  readonly documents?: TopicCompanionDocuments;
}

export interface TrackScanRecord {
  readonly id: string;
  readonly status: string;
  readonly nextTopicIndex?: number;
  readonly rateLimited?: boolean;
  readonly discovered: readonly DiscoveredTopic[];
}

export interface TrackDownloadTopic {
  readonly topicIndex: number;
}

export interface TrackDownloadRecord {
  readonly sourceTabId?: number | null;
  readonly completedTopicIndices?: readonly number[];
  readonly topics: readonly TrackDownloadTopic[];
}

export interface RuntimeResponse {
  readonly ok?: boolean;
  readonly error?: string;
  readonly scanId?: string;
  readonly scan?: TrackScanRecord;
  readonly trackDownload?: TrackDownloadRecord;
}

export type RuntimeMessageListener = (
  message: Record<string, ExternalValue>,
  sender: MessageSender,
  sendResponse: (response?: ExternalValue) => void,
) => boolean | undefined | void;

export type WebRequestListener = (details: WebRequestDetails) => void;

export type TabRemovedListener = (tabId: number) => void | Promise<void>;

export type TabUpdatedListener = (
  tabId: number,
  changeInfo: { readonly url?: string; readonly status?: string },
) => void | Promise<void>;

export interface RecordedBadgeText {
  readonly tabId: number;
  readonly text: string;
}

export type TabMessageHandler = (
  tabId: number,
  message: Record<string, ExternalValue>,
  options: TabMessageOptions,
) => Promise<Record<string, ExternalValue>>;

export type FetchHandler = (
  url: string,
  init?: RequestInit,
) => Promise<Response>;

export function probeTopics(
  message: Record<string, ExternalValue>,
): readonly ProbeTopicTarget[] {
  return Array.isArray(message.items)
    ? (message.items as readonly ProbeTopicTarget[])
    : [];
}

export function stringField(
  message: Record<string, ExternalValue>,
  key: string,
): string {
  const value = message[key];

  return typeof value === "string" ? value : "";
}
