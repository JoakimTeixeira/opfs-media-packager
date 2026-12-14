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
import type {
  ExternalRecord,
  ThrownValue,
} from "../lib/security/external-values.ts";
import type { RuntimeMessageResponse, TrackScan } from "./types.ts";

interface OpenTrackDownloadDependencies {
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly errorMessage: (error: ThrownValue, fallback?: string) => string;
}

export function createOpenTrackDownloadHandler({
  getTrackScan,
  errorMessage,
}: OpenTrackDownloadDependencies) {
  function handleOpenTrackDownload(
    message: ExternalRecord,
    sendResponse: RuntimeMessageResponse,
  ): boolean {
    getTrackScan(String(message.scanId))
      .then(async (scan) => {
        if (!scan?.discovered?.length) {
          throw new Error("No stream topics are ready to download.");
        }

        const selectedSet = Array.isArray(message.selectedTopicIndices)
          ? new Set(
              message.selectedTopicIndices.filter(
                (value): value is number =>
                  typeof value === "number" && Number.isSafeInteger(value),
              ),
            )
          : null;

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
          throw new Error(
            "No downloadable topic documents or streams were found.",
          );
        }

        const trackDownloadId = crypto.randomUUID();

        await chrome.storage.session.set({
          [`track-download:${trackDownloadId}`]: {
            title: scan.title,
            topics: queuedTopics,
            sourceTabId: scan.sourceTabId ?? null,
            completedTopicIndices: [],
            trackDownloadMode,
            outputFormat: outputFormatOrDefault(
              typeof message.outputFormat === "string"
                ? message.outputFormat
                : DEFAULT_DOWNLOAD_PREFERENCES.outputFormat,
            ),
            trackQualityPreference: trackQualityPreferenceOrDefault(
              typeof message.trackQualityPreference === "string"
                ? message.trackQualityPreference
                : DEFAULT_DOWNLOAD_PREFERENCES.trackQualityPreference,
            ),
            subtitleDownloadPreference: subtitleDownloadPreferenceOrDefault(
              typeof message.subtitleDownloadPreference === "string"
                ? message.subtitleDownloadPreference
                : DEFAULT_DOWNLOAD_PREFERENCES.subtitleDownloadPreference,
            ),
            segmentConcurrency: clampConcurrency(
              Number(message.segmentConcurrency) || DEFAULT_SEGMENT_CONCURRENCY,
            ),
          },
        });

        await chrome.tabs.create({
          url: chrome.runtime.getURL(`src/index.html?track=${trackDownloadId}`),
        });

        sendResponse({ ok: true });
      })
      .catch((error: ThrownValue) =>
        sendResponse({ error: errorMessage(error) }),
      );

    return true;
  }

  return Object.freeze({ handleOpenTrackDownload });
}
