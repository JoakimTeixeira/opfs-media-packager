import {
  externalRecord,
  type ExternalRecord,
  type ExternalValue,
  type ThrownValue,
} from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { isTrustedTrackFrameSender } from "../lib/security/extension-messages.ts";
import type {
  ActiveHeadlessProbe,
  HiddenFrameProbe,
  RuntimeMessageResponse,
  TrackScan,
  TrackTopic,
} from "./types.ts";
import {
  usableTrackTopics,
  type TrackTopicInput,
} from "../lib/track/track-plan.ts";

export function isPresent<Value>(
  value: Value | null | undefined,
): value is Value {
  return value !== null && value !== undefined;
}

export function errorMessage(error: ThrownValue, fallback = ""): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  const record = externalRecord(error);

  return typeof record?.message === "string" && record.message
    ? record.message
    : fallback;
}

export function originOfUrl(rawUrl: string): string {
  if (!rawUrl) {
    return "";
  }

  try {
    return new URL(rawUrl).origin;
  } catch {
    return "";
  }
}

function topicTargetUrl(
  scan: TrackScan,
  unresolvedLinks: Readonly<Record<string, string>>,
  topicIndex: number,
): string {
  return (
    safeMediaUrl(unresolvedLinks[String(topicIndex)]) ||
    scan.topics[topicIndex]?.url ||
    ""
  );
}

export function partitionSameOriginTopics(
  scan: TrackScan,
  indices: readonly number[],
  unresolvedLinks: Readonly<Record<string, string>>,
  sourceOrigin: string,
): { readonly sameOrigin: number[]; readonly crossOrigin: number[] } {
  const isSameOrigin = (topicIndex: number): boolean =>
    originOfUrl(topicTargetUrl(scan, unresolvedLinks, topicIndex)) ===
    sourceOrigin;

  return Object.freeze({
    sameOrigin: indices.filter(isSameOrigin),
    crossOrigin: indices.filter((index) => !isSameOrigin(index)),
  });
}

export function topicsFromOutline(
  outlineRecord: ExternalRecord | null,
  limit?: number,
): readonly TrackTopic[] {
  const rawTopics = Array.isArray(outlineRecord?.topics)
    ? outlineRecord.topics
    : [];

  const validTopics = rawTopics.filter((item): item is TrackTopicInput =>
    Boolean(safeMediaUrl(externalRecord(item)?.url)),
  );

  return usableTrackTopics(
    limit === undefined ? validTopics : validTopics.slice(0, limit),
  );
}

export function hiddenFrameKey(tabId: number, frameId: number): string {
  return `${tabId}:${frameId}`;
}

export function resolveHiddenFrameProbe(
  probes: ReadonlyMap<string, HiddenFrameProbe>,
  keyForFrame: (tabId: number, frameId: number) => string,
  tabId: number,
  frameId = 0,
  parentFrameId = -1,
) {
  if (frameId > 0) {
    const direct = probes.get(keyForFrame(tabId, frameId));

    if (direct) {
      return direct;
    }
  }

  if (parentFrameId > 0) {
    return probes.get(keyForFrame(tabId, parentFrameId)) || null;
  }

  return null;
}

export async function ensureMainWorldProbeInjected(
  tabId: number,
): Promise<boolean> {
  if (!chrome.scripting?.executeScript) {
    return false;
  }

  return chrome.scripting
    .executeScript({
      target: { tabId },
      files: ["dist/page-track-probe.js"],
      world: "MAIN",
    })
    .then(() => true)
    .catch(() => false);
}

export function resolveActiveHeadlessProbe(
  activeProbes: ReadonlyMap<string, ActiveHeadlessProbe>,
  message: ExternalRecord,
  sender: chrome.runtime.MessageSender,
): ActiveHeadlessProbe | null {
  if (
    sender.tab?.id === undefined ||
    !isTrustedTrackFrameSender(sender, chrome.runtime.id)
  ) {
    return null;
  }

  const requestId =
    typeof message.requestId === "string" ? message.requestId : "";

  const active = activeProbes.get(requestId);

  return active?.tabId === sender.tab.id &&
    active?.frameId === (sender.frameId ?? 0)
    ? active
    : null;
}

export function pauseMs(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

function handleAsyncExport(
  exporter: () => Promise<ExternalValue>,
  fallbackError: string,
  sendResponse: RuntimeMessageResponse,
  toErrorMessage: (error: ThrownValue, fallback?: string) => string,
): boolean {
  exporter()
    .then((result) => sendResponse(result))
    .catch((error: ThrownValue) =>
      sendResponse({
        ok: false,
        error: toErrorMessage(error, fallbackError),
      }),
    );

  return true;
}

export function createAsyncExportHandler(
  toErrorMessage: (error: ThrownValue, fallback?: string) => string,
) {
  return (
    exporter: () => Promise<ExternalValue>,
    fallbackError: string,
    sendResponse: RuntimeMessageResponse,
  ): boolean =>
    handleAsyncExport(exporter, fallbackError, sendResponse, toErrorMessage);
}
