import { repositoryRoot } from "../../../support/repository.ts";
import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import nodeVm from "node:vm";
import { readFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { type TopicCompanionDocuments } from "../../../../lib/materials/topic-assets.ts";

export interface ProbeTopicInput {
  readonly topicIndex: number;
  readonly id: string;
  readonly title: string;
  readonly sectionTitle?: string;
  readonly url: string;
}

export interface ProbedSubtitle {
  readonly url?: string;
  readonly label?: string;
  readonly language?: string;
}

export interface ProbedStream {
  readonly url?: string;
  readonly mediaUrl?: string;
  readonly linkedTitle?: string;
  readonly subtitles?: readonly ProbedSubtitle[];
  readonly documents?: TopicCompanionDocuments;
}

export interface ProbeBatchResult {
  readonly discovered: Map<number, ProbedStream | null>;
  readonly partialTopics: Map<number, ProbedStream | null>;
  readonly unresolvedIndices: readonly number[];
  readonly unresolvedLinks: Readonly<Record<string, string>>;
  readonly unresolvedLinkLists: Readonly<Record<string, readonly string[]>>;
  readonly rateLimited: boolean;
}

export interface ProbeMessageEvent {
  readonly source: ExternalValue;
  readonly origin: string;
  readonly data: ExternalValue;
}

export interface ProbeIncomingMessage {
  readonly requestId?: string;
  readonly type?: string;
  readonly topicIndex?: number;
  readonly stream?: ProbedStream | null;
  readonly partial?: boolean;
  readonly unresolvedIndices?: readonly number[];
  readonly unresolvedLinks?: Readonly<Record<string, string>>;
  readonly unresolvedLinkLists?: Readonly<Record<string, readonly string[]>>;
  readonly rateLimited?: boolean;
}

export type MessageListener = (event: ProbeMessageEvent) => void;

export type ProbeFetch = (
  url: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface ProbeSandboxOptions {
  readonly pageUrl?: string;
  readonly fetchImpl: ProbeFetch;
  readonly performanceEntries?: readonly Record<string, ExternalValue>[];
  readonly domProps?: readonly Record<string, ExternalValue>[];
}

export class FakeXHR {
  _method = "";
  _url = "";

  open(method: string, url: string): void {
    this._method = method;
    this._url = url;
  }

  setRequestHeader(): void {}
  send(): void {}
  addEventListener(): void {}
}

export interface ProbeWindow {
  [key: string]: ExternalValue;
  location: URL;
  addEventListener(type: string, listener: MessageListener): void;
  postMessage(data: ExternalValue, origin: string): void;
  fetch: ProbeFetch;
  XMLHttpRequest: typeof FakeXHR;
  performance: {
    getEntriesByType(type: string): readonly Record<string, ExternalValue>[];
  };
  document: {
    querySelectorAll(
      selector: string,
    ): readonly { getAttribute: () => string }[];
  };
  URL: typeof URL;
  URLSearchParams: typeof URLSearchParams;
  Blob: typeof Blob;
  Response: typeof Response;
  DecompressionStream: typeof DecompressionStream;
  Uint8Array: typeof Uint8Array;
  atob: typeof atob;
  btoa: typeof btoa;
  setTimeout(
    callback: (...args: ExternalValue[]) => void,
    delay?: number,
  ): ReturnType<typeof setTimeout>;
  clearTimeout: typeof clearTimeout;
  Object: typeof Object;
  Array: typeof Array;
  Map: typeof Map;
  Set: typeof Set;
  Promise: typeof Promise;
  JSON: typeof JSON;
  Number: typeof Number;
  String: typeof String;
  Boolean: typeof Boolean;
  RegExp: typeof RegExp;
  Math: typeof Math;
  window?: ProbeWindow;
  self?: ProbeWindow;
  globalThis?: ProbeWindow;
  __opfsMediaPackagerProbeLoaded?: boolean;
}

export interface ProbeSandbox {
  readonly windowObj: ProbeWindow;
  readonly context: nodeVm.Context;
  readonly postedMessages: readonly {
    readonly data: ExternalValue;
    readonly origin: string;
  }[];
  readonly scheduledDelays: readonly number[];
  readonly waitForMessages: (
    ...messageTypes: readonly string[]
  ) => Promise<void>;
  readonly runBatchProbe: (
    topics: readonly ProbeTopicInput[],
  ) => Promise<ProbeBatchResult>;
}

export const probeSource = await readFile(
  new URL("dist/page-track-probe.js", repositoryRoot),
  "utf8",
);

export const compiledProbeScript = new nodeVm.Script(probeSource, {
  filename: "page-track-probe.js",
});

export function encodeDeflatedEnvelope(
  payload: Record<string, ExternalValue>,
): string {
  const compressed = deflateSync(Buffer.from(JSON.stringify(payload), "utf8"));

  return JSON.stringify({ content: compressed.toString("base64") });
}

export function asProbeMessage(
  data: ExternalValue,
): ProbeIncomingMessage | null {
  return data && typeof data === "object"
    ? (data as ProbeIncomingMessage)
    : null;
}

export function fromVmRealm<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
