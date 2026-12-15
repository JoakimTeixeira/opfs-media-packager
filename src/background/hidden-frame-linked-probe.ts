import { safeMediaUrl } from "../lib/security/security.ts";
import { trimTrailingCharacters } from "../lib/shared/text-normalization.ts";
import { LINKED_TOPIC_STEP_PAUSE_MILLISECONDS } from "./track-scan-timing.ts";
import type { ExternalValue } from "../lib/security/external-values.ts";
import type {
  HiddenFrameHandle,
  HiddenFrameTopicOutcome,
  LinkedTopicVideoProbeOptions,
  LinkedTopicVideosProbeOptions,
  LinkedTopicVideosProbeResult,
  OpenHiddenIframeOptions,
  TrackScan,
} from "./types.ts";

const MAX_LINKED_PAGE_CANDIDATES = 5;

interface HiddenFrameLinkedProbeDependencies {
  readonly originOfUrl: (rawUrl: string) => string;
  readonly openAndObserveHiddenIframe: (
    options: OpenHiddenIframeOptions,
  ) => Promise<{
    readonly frame: HiddenFrameHandle;
    readonly outcome: HiddenFrameTopicOutcome;
  } | null>;
  readonly closeHiddenProbeFrameInTab: (
    tabId: number,
    probeId: string,
  ) => Promise<void>;
  readonly incrementCheckedTopicCount: (
    scanId: string,
  ) => Promise<TrackScan | null>;
  readonly pauseMs: (delayMs: number) => Promise<void>;
}

export function createHiddenFrameLinkedProbe({
  originOfUrl,
  openAndObserveHiddenIframe,
  closeHiddenProbeFrameInTab,
  incrementCheckedTopicCount,
  pauseMs,
}: HiddenFrameLinkedProbeDependencies) {
  function normalizedRoutePathKey(rawUrl: string): string {
    const safeUrl = safeMediaUrl(rawUrl);

    if (!safeUrl) {
      return "";
    }

    try {
      const parsed = new URL(safeUrl);
      const cleanPath = trimTrailingCharacters(parsed.pathname, "/") || "/";

      return `${parsed.origin}${cleanPath}${parsed.search}`;
    } catch {
      return "";
    }
  }

  function collectUniqueNonParentUrls(
    rawUrls: readonly ExternalValue[],
    parentTopicUrl: string,
    requiredOrigin = "",
  ): string[] {
    const parentKey = normalizedRoutePathKey(parentTopicUrl);
    const seen = new Set<string>();
    const resolved: string[] = [];

    for (const rawUrl of rawUrls) {
      const safeUrl = safeMediaUrl(rawUrl);

      if (!safeUrl) {
        continue;
      }

      if (requiredOrigin && originOfUrl(safeUrl) !== requiredOrigin) {
        continue;
      }

      const key = normalizedRoutePathKey(safeUrl);

      if (!key || (parentKey && key === parentKey) || seen.has(key)) {
        continue;
      }

      seen.add(key);
      resolved.push(safeUrl);

      if (resolved.length >= MAX_LINKED_PAGE_CANDIDATES) {
        break;
      }
    }

    return resolved;
  }

  function resolveTopicLinkedUrls(
    unresolvedLinks: Readonly<Record<string, string>>,
    unresolvedLinkLists: Readonly<Record<string, readonly string[]>>,
    topicIndex: number,
    parentTopicUrl = "",
  ): readonly string[] {
    const fromList = unresolvedLinkLists[String(topicIndex)];

    const rawList: readonly ExternalValue[] =
      Array.isArray(fromList) && fromList.length > 0
        ? fromList
        : [unresolvedLinks[String(topicIndex)]];

    return collectUniqueNonParentUrls(rawList, parentTopicUrl);
  }

  async function probeLinkedUrlInTempIframe(
    options: LinkedTopicVideoProbeOptions & { readonly linkedUrl: string },
  ): Promise<HiddenFrameTopicOutcome> {
    if (originOfUrl(options.linkedUrl) !== options.sourceOrigin) {
      return Object.freeze({
        captured: false,
        streamKey: options.previousStreamKey,
        linkedUrl: options.linkedUrl,
      });
    }

    const run = await openAndObserveHiddenIframe({
      scanId: options.scanId,
      sourceTabId: options.sourceTabId,
      topicIndex: options.topicIndex,
      item: options.item,
      targetUrl: options.linkedUrl,
      isLinkedVideo: true,
      previousStreamKey: "",
      deferCountChecked: options.deferCountChecked,
      appendDistinctVideo: options.appendDistinctVideo,
      linkedPostMode: options.linkedPostMode,
    });

    if (run) {
      await closeHiddenProbeFrameInTab(options.sourceTabId, run.frame.probeId);

      return run.outcome;
    }

    return Object.freeze({
      captured: false,
      streamKey: options.previousStreamKey,
      linkedUrl: options.linkedUrl,
    });
  }

  async function probeLinkedUrlsInHiddenFrames(
    options: LinkedTopicVideosProbeOptions,
  ): Promise<LinkedTopicVideosProbeResult> {
    const sameOriginUrls = collectUniqueNonParentUrls(
      options.linkedUrls,
      options.item.url,
      options.sourceOrigin,
    );

    const crossOriginUrl =
      options.linkedUrls.find(
        (url) => originOfUrl(url) !== options.sourceOrigin,
      ) || "";

    if (!sameOriginUrls.length && !crossOriginUrl && !options.deferFinalCount) {
      await incrementCheckedTopicCount(options.scanId);
    }

    const cursor = { lastStreamKey: options.previousStreamKey };

    for (const [position, url] of sameOriginUrls.entries()) {
      if (position > 0) {
        await pauseMs(LINKED_TOPIC_STEP_PAUSE_MILLISECONDS);
      }

      const isLast = position === sameOriginUrls.length - 1;

      const outcome = await probeLinkedUrlInTempIframe({
        scanId: options.scanId,
        sourceTabId: options.sourceTabId,
        sourceOrigin: options.sourceOrigin,
        topicIndex: options.topicIndex,
        item: options.item,
        linkedUrl: url,
        previousStreamKey: "",
        deferCountChecked:
          Boolean(crossOriginUrl) ||
          !isLast ||
          Boolean(options.deferFinalCount),
        appendDistinctVideo: true,
        linkedPostMode: true,
      });

      cursor.lastStreamKey = outcome.streamKey || cursor.lastStreamKey;
    }

    return Object.freeze({
      crossOriginUrl,
      lastStreamKey: cursor.lastStreamKey,
    });
  }

  return Object.freeze({
    resolveTopicLinkedUrls,
    probeLinkedUrlInTempIframe,
    probeLinkedUrlsInHiddenFrames,
  });
}
