import { uniqueBy } from "../lib/shared/unique-by.ts";
import { boundedText } from "../lib/security/security.ts";
import {
  externalRecord,
  type ExternalRecord,
} from "../lib/security/external-values.ts";
import {
  cleanLinkedTitle,
  uniqueQualityOptions,
} from "./track-topic-stream-merge.ts";
import { streamIdentity } from "../lib/media/stream-identity.ts";
import { normalizeTopicTitleKey } from "../lib/track/track-plan.ts";
import {
  detectedStreamKey,
  isPresent,
  normalizedOutlineUrl,
} from "./manifest-recording-helpers.ts";
import type {
  HlsMasterMetadata,
  VideoQualityOption,
} from "../lib/media/hls-master.ts";
import type { ProbedStream, TabDetectionState } from "./types.ts";
import {
  captureManifestPageGeneration,
  prepareManifestRecording,
  resolveManifestQualityOptions,
} from "./manifest-recording-stages.ts";

const MAX_ACTIVE_PAGE_HEADING_LENGTH = 240;
const MAX_RECORDED_MANIFEST_STREAMS = 25;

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
  readonly currentTabGeneration: (tabId: number) => number;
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

interface SaveManifestStreamInput {
  readonly details: chrome.webRequest.OnCompletedDetails;
  readonly tabId: number;
  readonly pageUrl: string;
  readonly manifestUrl: string;
  readonly metadata: HlsMasterMetadata;
  readonly qualityOptions: readonly VideoQualityOption[];
  readonly tabTitle: string;
  readonly pageHeading: string;
  readonly loadGeneration: number;
}

async function fetchActiveTabHeading(tabId: number): Promise<string> {
  const headingResponse = externalRecord(
    await chrome.tabs
      .sendMessage(tabId, { type: "get-page-heading" }, { frameId: 0 })
      .catch(() => null),
  );

  return typeof headingResponse?.title === "string"
    ? boundedText(headingResponse.title, MAX_ACTIVE_PAGE_HEADING_LENGTH).trim()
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

function upgradedStreamTitle(
  previousTitle: string,
  tabTitle: string,
  pageHeading: string,
): string {
  if (isGenericStreamTitle(previousTitle, tabTitle)) {
    return pageHeading;
  }

  return "";
}

function matchedOutlineTopic(
  trackOutline: unknown,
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

  const mergedSubtitles = uniqueBy(
    [...existing.subtitles, ...metadata.subtitles],
    (track) => track.url,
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

export function createManifestRecordingService({
  capturedInHiddenFrame,
  inspectAuthorizedManifest,
  mediaAuthorizationRuleId,
  getState,
  findAvailableQualityOptions,
  enqueueDetection,
  synchronizePageState,
  currentTabGeneration,
  clearExtensionPageState,
  setState,
  storeProbedStream,
}: ManifestRecordingDependencies) {
  async function saveManifestStream({
    details,
    tabId,
    pageUrl,
    manifestUrl,
    metadata,
    qualityOptions,
    tabTitle,
    pageHeading,
    loadGeneration,
  }: SaveManifestStreamInput): Promise<ProbedStream | null> {
    return enqueueDetection(async () => {
      const currentTab = await chrome.tabs.get(tabId);

      if (
        currentTab.url !== pageUrl ||
        currentTabGeneration(tabId) !== loadGeneration
      ) {
        return null;
      }

      const current = await synchronizePageState(tabId, pageUrl);
      const key = streamIdentity(manifestUrl) || manifestUrl;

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
            upgradedStreamTitle(previous.title, tabTitle, pageHeading),
          )
        : detected;

      const streams = [
        stream,
        ...current.streams.filter((entry) => detectedStreamKey(entry) !== key),
      ];

      await setState(tabId, {
        ...current,
        streams: streams.slice(0, MAX_RECORDED_MANIFEST_STREAMS),
      });

      return stream;
    });
  }

  async function recordManifest(
    details: chrome.webRequest.OnCompletedDetails,
  ): Promise<void> {
    const pageContext = await prepareManifestRecording(details, {
      capturedInHiddenFrame,
      enqueueDetection,
      clearExtensionPageState,
    });

    if (!pageContext) {
      return;
    }

    const { tabId, pageUrl, tabTitle } = pageContext;

    const loadGeneration = await captureManifestPageGeneration(tabId, pageUrl, {
      enqueueDetection,
      synchronizePageState,
      currentTabGeneration,
    });

    if (loadGeneration === null) {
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

    const qualityOptions = await resolveManifestQualityOptions(
      manifestUrl,
      pageUrl,
      details.url,
      metadata,
      existing,
      findAvailableQualityOptions,
    );

    const pageHeading =
      !existing || isGenericStreamTitle(existing.title, tabTitle)
        ? await fetchActiveTabHeading(tabId)
        : "";

    const saved = await saveManifestStream({
      details,
      tabId,
      pageUrl,
      manifestUrl,
      metadata,
      qualityOptions,
      tabTitle,
      pageHeading,
      loadGeneration,
    });

    if (saved) {
      await storeProbedStream(tabId, saved);
    }
  }

  return Object.freeze({
    recordManifest,
    fetchActiveTabHeading,
    isGenericStreamTitle,
    matchedOutlineTopic,
  });
}
