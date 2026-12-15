import {
  externalRecord,
  type ExternalRecord,
  type ExternalValue,
} from "../lib/security/external-values.ts";
import type { RuntimeMessageHandler, RuntimeMessageResponse } from "./types.ts";

interface TrackDownloadMessageDependencies {
  readonly handleOpenTrackDownload: (
    message: ExternalRecord,
    sendResponse: RuntimeMessageResponse,
  ) => boolean;
  readonly handleAsyncExport: (
    exporter: () => Promise<ExternalValue>,
    fallbackError: string,
    sendResponse: RuntimeMessageResponse,
  ) => boolean;
  readonly exportExcalidrawSvg: (
    rawUrl: string,
    tabId?: number,
    frameToken?: string,
  ) => Promise<ExternalValue>;
  readonly exportSlidesToPdf: (
    rawUrl: string,
    tabId?: number,
    frameToken?: string,
  ) => Promise<ExternalValue>;
  readonly mergeTrackDownloadPreferences: (
    current: ExternalRecord,
    message: ExternalRecord,
  ) => ExternalRecord;
}

export function createTrackDownloadMessageHandlers({
  handleOpenTrackDownload,
  handleAsyncExport,
  exportExcalidrawSvg,
  exportSlidesToPdf,
  mergeTrackDownloadPreferences,
}: TrackDownloadMessageDependencies): Readonly<
  Record<string, RuntimeMessageHandler>
> {
  return Object.freeze({
    "open-track-download"(message, _sender, sendResponse) {
      return handleOpenTrackDownload(message, sendResponse);
    },
    "export-diagram-svg"(message, sender, sendResponse) {
      const rawUrl = typeof message.url === "string" ? message.url : "";

      const frameToken =
        typeof message.frameToken === "string" ? message.frameToken : "";

      return handleAsyncExport(
        () => exportExcalidrawSvg(rawUrl, sender.tab?.id, frameToken),
        "Could not export diagram SVG.",
        sendResponse,
      );
    },
    "export-slides-pdf"(message, sender, sendResponse) {
      const rawUrl = typeof message.url === "string" ? message.url : "";

      const frameToken =
        typeof message.frameToken === "string" ? message.frameToken : "";

      return handleAsyncExport(
        () => exportSlidesToPdf(rawUrl, sender.tab?.id, frameToken),
        "Could not export slides PDF.",
        sendResponse,
      );
    },
    "take-track-download"(message, _sender, sendResponse) {
      const key = `track-download:${String(message.trackDownloadId)}`;

      chrome.storage.session
        .get(key)
        .then((stored) => {
          sendResponse({ trackDownload: stored[key] || null });
        })
        .catch(() => sendResponse({ trackDownload: null }));

      return true;
    },
    "complete-track-download-topic"(message, _sender, sendResponse) {
      const key = `track-download:${String(message.trackDownloadId)}`;
      const topicIndex = message.topicIndex;

      if (typeof topicIndex !== "number" || !Number.isInteger(topicIndex)) {
        sendResponse({ ok: false });

        return false;
      }

      chrome.storage.session
        .get(key)
        .then(async (stored) => {
          const current = externalRecord(stored[key]);

          if (!current) {
            return;
          }

          const existing = Array.isArray(current.completedTopicIndices)
            ? current.completedTopicIndices.filter(
                (completedIndex): completedIndex is number =>
                  typeof completedIndex === "number" &&
                  Number.isInteger(completedIndex),
              )
            : [];

          if (existing.includes(topicIndex)) {
            return;
          }

          await chrome.storage.session.set({
            [key]: {
              ...current,
              completedTopicIndices: [...existing, topicIndex],
            },
          });
        })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
    "update-track-download-preferences"(message, _sender, sendResponse) {
      const trackDownloadId =
        typeof message.trackDownloadId === "string"
          ? message.trackDownloadId
          : "";

      if (!trackDownloadId) {
        sendResponse({ ok: false });

        return false;
      }

      const key = `track-download:${trackDownloadId}`;

      chrome.storage.session
        .get(key)
        .then(async (stored) => {
          const current = externalRecord(stored[key]);

          if (!current) {
            return;
          }

          await chrome.storage.session.set({
            [key]: mergeTrackDownloadPreferences(current, message),
          });
        })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
  });
}
