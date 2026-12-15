import { boundedText, safeMediaUrl } from "../lib/security/security.ts";
import {
  externalRecord,
  type ExternalRecord,
  type ExternalValue,
} from "../lib/security/external-values.ts";
import { hlsManifestKind, directQualityOption } from "../background-media.ts";
import {
  cleanLinkedTitle,
  uniqueQualityOptions,
} from "./track-topic-stream-merge.ts";
import { isExtensionOwnedPageUrl } from "../lib/media/stream-collection.ts";
import { trimTrailingCharacters } from "../lib/shared/text-normalization.ts";
import {
  isDirectVideoUrl,
  streamIdentity,
} from "../lib/media/stream-identity.ts";
import { normalizeTopicTitleKey } from "../lib/track/track-plan.ts";
import type {
  HlsMasterMetadata,
  VideoQualityOption,
} from "../lib/media/hls-master.ts";
import type { ProbedStream, TabDetectionState } from "./types.ts";

interface ManifestRecordingDependencies {
  readonly capturedInHiddenFrame: (
    details: chrome.webRequest.OnCompletedDetails,
  ) => Promise<boolean>;
  readonly inspectAuthorizedManifest: (
    url: string,
    pageUrl: string,
    ruleId: number,
    tabId: number,
  ) => Promise<{
    readonly manifestUrl: string;
    readonly metadata: HlsMasterMetadata;
  }>;
  readonly mediaAuthorizationRuleId: number;
  readonly getState: (tabId: number) => Promise<TabDetectionState>;
  readonly findAvailableQualityOptions: (
    manifestUrl: string,
    pageUrl: string,
  ) => Promise<readonly VideoQualityOption[]>;
  readonly enqueueDetection: <Value>(
    task: () => Promise<Value>,
  ) => Promise<Value>;
  readonly synchronizePageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<TabDetectionState>;
  readonly clearExtensionPageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<void>;
  readonly setState: (tabId: number, state: TabDetectionState) => Promise<void>;
  readonly storeProbedStream: (
    tabId: number,
    stream: ProbedStream,
  ) => Promise<void>;
}

export function createManifestRecordingService({
  capturedInHiddenFrame,
  inspectAuthorizedManifest,
  mediaAuthorizationRuleId,
  getState,
  findAvailableQualityOptions,
  enqueueDetection,
  synchronizePageState,
  clearExtensionPageState,
  setState,
  storeProbedStream,
}: ManifestRecordingDependencies) {
  function isPresent<Value>(value: Value | null | undefined): value is Value {
    return value !== null && value !== undefined;
  }

  async function fetchActiveTabHeading(tabId: number): Promise<string> {
    const headingResponse = externalRecord(
      await chrome.tabs
        .sendMessage(tabId, { type: "get-page-heading" }, { frameId: 0 })
        .catch(() => null),
    );

    return typeof headingResponse?.title === "string"
      ? boundedText(headingResponse.title, 240).trim()
      : "";
  }

  function isGenericStreamTitle(title: string, tabTitle: string): boolean {
    const trimmed = title.trim();

    if (
      !trimmed ||
      trimmed === "Detected HLS manifest" ||
      trimmed === "Track stream"
    ) {
      return true;
    }

    const cleanedTab = tabTitle ? cleanLinkedTitle(tabTitle) : "";

    return Boolean(
      (Boolean(tabTitle?.trim()) && trimmed === tabTitle.trim()) ||
      trimmed === cleanedTab,
    );
  }

  function normalizedOutlineUrl(rawUrl: string): string {
    const safe = safeMediaUrl(rawUrl);

    if (!safe) {
      return "";
    }

    try {
      const parsed = new URL(safe);

      return `${parsed.origin}${trimTrailingCharacters(parsed.pathname, "/")}`.toLowerCase();
    } catch {
      return "";
    }
  }

  function matchedOutlineTopic(
    trackOutline: ExternalValue,
    pageUrl: string,
    heading: string,
  ): ExternalRecord | null {
    const outlineRecord = externalRecord(trackOutline);

    const rawTopics = Array.isArray(outlineRecord?.topics)
      ? outlineRecord.topics
      : [];

    if (!rawTopics.length) {
      return null;
    }

    const topicRecords = rawTopics
      .map((candidate) => externalRecord(candidate))
      .filter(isPresent);

    const activeMatch = topicRecords.find(
      (topic) => topic.navigationIndex === -1,
    );

    if (activeMatch) {
      return activeMatch;
    }

    const targetNormalizedUrl = normalizedOutlineUrl(pageUrl);

    const urlMatches = targetNormalizedUrl
      ? topicRecords.filter(
          (topic) =>
            typeof topic.url === "string" &&
            normalizedOutlineUrl(topic.url) === targetNormalizedUrl,
        )
      : [];

    if (urlMatches.length === 1) {
      return urlMatches[0];
    }

    const headingKey = heading ? normalizeTopicTitleKey(heading) : "";

    const headingMatches = headingKey
      ? topicRecords.filter(
          (topic) =>
            typeof topic.fileTitle === "string" &&
            normalizeTopicTitleKey(topic.fileTitle) === headingKey,
        )
      : [];

    return headingMatches.length === 1 ? headingMatches[0] : null;
  }

  function updatedManifestStream(
    existing: ProbedStream,
    detectedUrl: string,
    metadata: HlsMasterMetadata,
    qualityOptions: readonly VideoQualityOption[],
    upgradedTitle = "",
  ): ProbedStream {
    const mergedQualityOptions = uniqueQualityOptions([
      ...existing.qualityOptions,
      ...qualityOptions,
    ]);

    const mergedSubtitles = [
      ...existing.subtitles,
      ...metadata.subtitles,
    ].filter(
      (track, index, all) =>
        all.findIndex((item) => item.url === track.url) === index,
    );

    return {
      ...existing,
      ...(upgradedTitle ? { title: upgradedTitle } : {}),
      url: metadata.isMaster ? detectedUrl : existing.url,
      kind: metadata.isMaster ? "master" : existing.kind,
      qualityOptions: mergedQualityOptions,
      subtitles: mergedSubtitles,
    };
  }

  async function recordManifest(
    details: chrome.webRequest.OnCompletedDetails,
  ): Promise<void> {
    const isHls = hlsManifestKind(details.url);

    const isDirect =
      Boolean(safeMediaUrl(details.url)) && isDirectVideoUrl(details.url);

    if (
      details.tabId < 0 ||
      details.statusCode < 200 ||
      details.statusCode >= 400 ||
      (!isHls && !isDirect)
    ) {
      return;
    }

    if (await capturedInHiddenFrame(details)) {
      return;
    }

    if (!isHls) {
      return;
    }

    const tabId = details.tabId;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const pageUrl = tab?.url || "";

    if (!pageUrl) {
      return;
    }

    if (isExtensionOwnedPageUrl(pageUrl, chrome.runtime.getURL(""))) {
      await enqueueDetection(async () => {
        const currentTab = await chrome.tabs.get(tabId).catch(() => null);

        if (currentTab?.url === pageUrl) {
          await clearExtensionPageState(tabId, pageUrl);
        }
      });

      return;
    }

    const { manifestUrl, metadata } = await inspectAuthorizedManifest(
      details.url,
      pageUrl,
      mediaAuthorizationRuleId,
      tabId,
    );

    const snapshot = await getState(tabId);
    const key = streamIdentity(manifestUrl) || manifestUrl;

    const existing =
      snapshot.pageUrl === pageUrl
        ? snapshot.streams.find((stream) => detectedStreamKey(stream) === key)
        : undefined;

    const detectedQualityOption = metadata.isMaster
      ? null
      : directQualityOption(details.url);

    const playerQualityOptions =
      existing || (metadata.isMaster && metadata.qualityOptions.length)
        ? []
        : await findAvailableQualityOptions(manifestUrl, pageUrl);

    const qualityOptions = uniqueQualityOptions(
      [
        ...metadata.qualityOptions,
        detectedQualityOption,
        ...playerQualityOptions,
      ].filter(isPresent),
    );

    const tabTitle = tab?.title || "";

    const pageHeading =
      !existing || isGenericStreamTitle(existing.title, tabTitle)
        ? await fetchActiveTabHeading(tabId)
        : "";

    const saved = await enqueueDetection(async () => {
      const currentTab = await chrome.tabs.get(tabId);

      if (currentTab.url !== pageUrl) {
        return null;
      }

      const current = await synchronizePageState(tabId, pageUrl);

      const previous = current.streams.find(
        (candidateStream) => detectedStreamKey(candidateStream) === key,
      );

      const detected: ProbedStream = {
        key,
        url: manifestUrl,
        host: new URL(details.url).host,
        title:
          pageHeading || cleanLinkedTitle(tabTitle) || "Detected HLS manifest",
        sourceUrl: pageUrl,
        kind: metadata.isMaster ? "master" : "media",
        qualityOptions,
        subtitles: metadata.subtitles,
        detectedAt: Date.now(),
      };

      const stream = previous
        ? updatedManifestStream(
            previous,
            manifestUrl,
            metadata,
            qualityOptions,
            isGenericStreamTitle(previous.title, tabTitle) ? pageHeading : "",
          )
        : detected;

      const streams = [
        stream,
        ...current.streams.filter((entry) => detectedStreamKey(entry) !== key),
      ];

      await setState(tabId, { ...current, streams: streams.slice(0, 25) });

      return stream;
    });

    if (saved) {
      await storeProbedStream(tabId, saved);
    }
  }

  function detectedStreamKey(stream: ProbedStream): string {
    return streamIdentity(stream.url) || stream.key || stream.url;
  }

  return Object.freeze({
    recordManifest,
    fetchActiveTabHeading,
    isGenericStreamTitle,
    matchedOutlineTopic,
  });
}
