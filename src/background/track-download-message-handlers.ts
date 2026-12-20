import {
  externalRecord,
  type ExternalRecord,
} from "../lib/security/external-values.ts";
import type {
  ProbedStream,
  RuntimeMessageHandler,
  RuntimeMessageResponse,
  SubtitleCandidate,
} from "./types.ts";

interface TrackDownloadMessageDependencies {
  readonly handleOpenTrackDownload: (
    message: ExternalRecord,
    sendResponse: RuntimeMessageResponse,
  ) => boolean;
  readonly handleAsyncExport: (
    exporter: () => Promise<unknown>,
    fallbackError: string,
    sendResponse: RuntimeMessageResponse,
  ) => boolean;
  readonly exportExcalidrawSvg: (
    rawUrl: string,
    tabId?: number,
    frameToken?: string,
  ) => Promise<unknown>;
  readonly exportSlidesToPdf: (
    rawUrl: string,
    tabId?: number,
    frameToken?: string,
  ) => Promise<unknown>;
  readonly mergeTrackDownloadPreferences: (
    current: ExternalRecord,
    message: ExternalRecord,
  ) => ExternalRecord;
  readonly resolveEmbedPlayerStream?: (
    rawEmbedUrl: string,
    sourceUrl: string,
    extraSubtitleUrls?: readonly SubtitleCandidate[],
    ruleId?: number,
    fallbackText?: string,
    sourceTabId?: number | null,
  ) => Promise<ProbedStream | null>;
  readonly refreshStreamFromSource?: (request: {
    readonly embedUrl: string;
    readonly sourceUrl: string;
    readonly title: string;
    readonly sourceTabId: number | null;
  }) => Promise<ProbedStream | null>;
  readonly mediaAuthorizationRuleId?: number;
}

async function recordCompletedTrackTopic(
  key: string,
  topicIndex: number,
): Promise<void> {
  const stored = await chrome.storage.session.get(key);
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
}

async function updateTrackDownloadPreferences(
  key: string,
  message: ExternalRecord,
  mergeTrackDownloadPreferences: TrackDownloadMessageDependencies["mergeTrackDownloadPreferences"],
): Promise<void> {
  const stored = await chrome.storage.session.get(key);
  const current = externalRecord(stored[key]);

  if (!current) {
    return;
  }

  await chrome.storage.session.set({
    [key]: mergeTrackDownloadPreferences(current, message),
  });
}

export function createTrackDownloadMessageHandlers({
  handleOpenTrackDownload,
  handleAsyncExport,
  exportExcalidrawSvg,
  exportSlidesToPdf,
  mergeTrackDownloadPreferences,
  resolveEmbedPlayerStream,
  refreshStreamFromSource,
  mediaAuthorizationRuleId,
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
    "refresh-embed-stream"(message, _sender, sendResponse) {
      const embedUrl =
        typeof message.embedUrl === "string" ? message.embedUrl : "";

      const sourceUrl =
        typeof message.sourceUrl === "string" ? message.sourceUrl : "";

      const title = typeof message.title === "string" ? message.title : "";

      const sourceTabId =
        typeof message.sourceTabId === "number" ? message.sourceTabId : null;

      if (!embedUrl && !sourceUrl) {
        sendResponse({ stream: null });

        return false;
      }

      if (refreshStreamFromSource) {
        refreshStreamFromSource({ embedUrl, sourceUrl, title, sourceTabId })
          .then((stream) => sendResponse({ stream }))
          .catch(() => sendResponse({ stream: null }));

        return true;
      }

      if (!embedUrl || !resolveEmbedPlayerStream) {
        sendResponse({ stream: null });

        return false;
      }

      resolveEmbedPlayerStream(
        embedUrl,
        sourceUrl,
        [],
        mediaAuthorizationRuleId,
        title,
        sourceTabId,
      )
        .then((stream) => sendResponse({ stream }))
        .catch(() => sendResponse({ stream: null }));

      return true;
    },
    "complete-track-download-topic"(message, _sender, sendResponse) {
      const key = `track-download:${String(message.trackDownloadId)}`;
      const topicIndex = message.topicIndex;

      if (typeof topicIndex !== "number" || !Number.isInteger(topicIndex)) {
        sendResponse({ ok: false });

        return false;
      }

      recordCompletedTrackTopic(key, topicIndex)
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

      updateTrackDownloadPreferences(
        key,
        message,
        mergeTrackDownloadPreferences,
      )
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
  });
}
