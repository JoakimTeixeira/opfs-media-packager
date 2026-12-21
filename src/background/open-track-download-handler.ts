import { isTopicDownloadableForMode } from "../lib/materials/topic-assets.ts";
import {
  clampConcurrency,
  DEFAULT_SEGMENT_CONCURRENCY,
} from "../lib/downloads/segments.ts";
import {
  DEFAULT_DOWNLOAD_PREFERENCES,
  outputFormatOrDefault,
  subtitleDownloadPreferenceOrDefault,
  trackDownloadModeOrDefault,
  trackQualityPreferenceOrDefault,
} from "../lib/downloads/download-preferences.ts";
import type { ExternalRecord } from "../lib/security/external-values.ts";
import type {
  DiscoveredTopicStream,
  RuntimeMessageResponse,
  TrackScan,
} from "./types.ts";

interface OpenTrackDownloadDependencies {
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly errorMessage: (error: unknown, fallback?: string) => string;
}

function parseSelectedTopicIndices(
  rawIndices: unknown,
): ReadonlySet<number> | null {
  if (!Array.isArray(rawIndices)) {
    return null;
  }

  return new Set(
    rawIndices.filter(
      (value): value is number =>
        typeof value === "number" && Number.isSafeInteger(value),
    ),
  );
}

function stringOrDefault(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function selectDownloadableTopics(scan: TrackScan, message: ExternalRecord) {
  if (!scan.discovered?.length) {
    throw new Error("No stream topics are ready to download.");
  }

  const selectedSet = parseSelectedTopicIndices(message.selectedTopicIndices);

  const selectedTopics = [...scan.discovered]
    .sort((left, right) => left.topicIndex - right.topicIndex)
    .filter((item) => !selectedSet || selectedSet.has(item.topicIndex));

  if (!selectedTopics.length) {
    throw new Error("Select at least one topic to download.");
  }

  const trackDownloadMode = trackDownloadModeOrDefault(
    message.trackDownloadMode,
  );

  const queuedTopics = selectedTopics.filter((item) =>
    isTopicDownloadableForMode(item, trackDownloadMode),
  );

  if (!queuedTopics.length) {
    throw new Error("No downloadable topic documents or streams were found.");
  }

  return { trackDownloadMode, queuedTopics };
}

function withRescanReference(scan: TrackScan, item: DiscoveredTopicStream) {
  const trackTopic = scan.topics?.[item.topicIndex];

  return trackTopic ? { ...item, trackTopic } : item;
}

function buildTrackDownloadRecord(
  scan: TrackScan,
  message: ExternalRecord,
  selection: ReturnType<typeof selectDownloadableTopics>,
) {
  const trackUrl = scan.trackUrl || scan.topics?.[0]?.url;

  return {
    title: scan.title,
    topics: selection.queuedTopics.map((item) =>
      withRescanReference(scan, item),
    ),
    sourceTabId: scan.sourceTabId ?? null,
    ...(trackUrl ? { trackUrl } : {}),
    completedTopicIndices: [],
    trackDownloadMode: selection.trackDownloadMode,
    outputFormat: outputFormatOrDefault(
      stringOrDefault(
        message.outputFormat,
        DEFAULT_DOWNLOAD_PREFERENCES.outputFormat,
      ),
    ),
    trackQualityPreference: trackQualityPreferenceOrDefault(
      stringOrDefault(
        message.trackQualityPreference,
        DEFAULT_DOWNLOAD_PREFERENCES.trackQualityPreference,
      ),
    ),
    subtitleDownloadPreference: subtitleDownloadPreferenceOrDefault(
      stringOrDefault(
        message.subtitleDownloadPreference,
        DEFAULT_DOWNLOAD_PREFERENCES.subtitleDownloadPreference,
      ),
    ),
    segmentConcurrency: clampConcurrency(
      Number(message.segmentConcurrency) || DEFAULT_SEGMENT_CONCURRENCY,
    ),
  };
}

async function openTrackDownloadSession(
  getTrackScan: OpenTrackDownloadDependencies["getTrackScan"],
  message: ExternalRecord,
): Promise<void> {
  const scan = await getTrackScan(String(message.scanId));

  if (!scan?.discovered?.length) {
    throw new Error("No stream topics are ready to download.");
  }

  const selection = selectDownloadableTopics(scan, message);
  const trackDownloadId = crypto.randomUUID();

  await chrome.storage.session.set({
    [`track-download:${trackDownloadId}`]: buildTrackDownloadRecord(
      scan,
      message,
      selection,
    ),
  });

  await chrome.tabs.create({
    url: chrome.runtime.getURL(`src/index.html?track=${trackDownloadId}`),
  });
}

export function createOpenTrackDownloadHandler({
  getTrackScan,
  errorMessage,
}: OpenTrackDownloadDependencies) {
  function handleOpenTrackDownload(
    message: ExternalRecord,
    sendResponse: RuntimeMessageResponse,
  ): boolean {
    openTrackDownloadSession(getTrackScan, message)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => sendResponse({ error: errorMessage(error) }));

    return true;
  }

  return Object.freeze({ handleOpenTrackDownload });
}
