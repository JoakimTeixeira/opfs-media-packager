import {
  boundedText,
  safeMediaUrl,
  validTabId,
} from "../lib/security/security.ts";
import { externalRecord } from "../lib/security/external-values.ts";
import { isTrustedTrackSender } from "../lib/security/extension-messages.ts";
import type {
  RuntimeMessageHandler,
  RuntimeMessageResponse,
  TabDetectionState,
  TrackScan,
} from "./types.ts";
import { topicsFromOutline } from "./background-helpers.ts";

const MAX_TRACK_OUTLINE_TOPICS = 500;
const MAX_TRACK_OUTLINE_TITLE_LENGTH = 240;

interface TrackScanMessageDependencies {
  readonly originOfUrl: (url: string) => string;
  readonly outlineKey: (tabId: number) => string;
  readonly enqueueDetection: <Value>(
    task: () => Promise<Value>,
  ) => Promise<Value>;
  readonly synchronizePageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<TabDetectionState>;
  readonly setTrackScan: (scan: TrackScan) => Promise<void>;
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly runHeadlessTrackScan: (
    scanId: string,
    sourceTabId: number | null,
  ) => Promise<void>;
  readonly errorMessage: (error: unknown, fallback?: string) => string;
}

export function createTrackScanMessageHandlers({
  originOfUrl,
  outlineKey,
  enqueueDetection,
  synchronizePageState,
  setTrackScan,
  getTrackScan,
  runHeadlessTrackScan,
  errorMessage,
}: TrackScanMessageDependencies): Readonly<
  Record<string, RuntimeMessageHandler>
> {
  async function startTrackScan(
    scan: TrackScan,
    sourceTabId: number | null,
    sendResponse: RuntimeMessageResponse,
  ): Promise<void> {
    await setTrackScan(scan);

    await chrome.tabs.create({
      url: chrome.runtime.getURL(`src/track.html?scan=${scan.id}`),
    });

    runHeadlessTrackScan(scan.id, sourceTabId).catch(() => {});
    sendResponse({ scanId: scan.id });
  }

  return Object.freeze({
    "track-outline"(message, sender, sendResponse) {
      const tabId = sender.tab?.id;

      const senderUrl = sender.url || "";

      const pageUrl =
        typeof message.pageUrl === "string" ? message.pageUrl : senderUrl;

      if (
        tabId === undefined ||
        !isTrustedTrackSender({ ...sender, url: pageUrl }, chrome.runtime.id) ||
        originOfUrl(pageUrl) !== originOfUrl(senderUrl)
      ) {
        return false;
      }

      const outlineRecord = externalRecord(message.outline);
      const topics = topicsFromOutline(outlineRecord, MAX_TRACK_OUTLINE_TOPICS);

      const outline = {
        title:
          boundedText(outlineRecord?.title, MAX_TRACK_OUTLINE_TITLE_LENGTH) ||
          "Track",
        topics,
        pageUrl,
      };

      const key = outlineKey(tabId);

      enqueueDetection(async () => {
        const currentTab = await chrome.tabs.get(tabId);

        if (currentTab.url !== pageUrl) {
          return undefined;
        }

        await synchronizePageState(tabId, pageUrl);
        const stored = await chrome.storage.session.get(key);
        const existing = externalRecord(stored[key]);

        const existingCount = Array.isArray(existing?.topics)
          ? existing.topics.length
          : 0;

        if (existing?.pageUrl === pageUrl && existingCount > topics.length) {
          return undefined;
        }

        await chrome.storage.session.set({ [key]: outline });

        return undefined;
      })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
    "start-track-scan"(message, _sender, sendResponse) {
      const outlineRecord = externalRecord(message.outline);
      const topics = topicsFromOutline(outlineRecord);

      if (!topics.length) {
        sendResponse({
          error: "No topic links were found on this track page.",
        });

        return false;
      }

      const rawTitle = outlineRecord?.title;

      const sourceTabId = validTabId(message.sourceTabId)
        ? message.sourceTabId
        : null;

      const trackUrl = safeMediaUrl(outlineRecord?.pageUrl);

      const scan: TrackScan = {
        id: crypto.randomUUID(),
        title: typeof rawTitle === "string" && rawTitle ? rawTitle : "Track",
        topics,
        discovered: [],
        nextTopicIndex: 0,
        currentTopicIndex: null,
        status: "scanning",
        sourceTabId,
        ...(trackUrl ? { trackUrl } : {}),
        startedAt: Date.now(),
      };

      startTrackScan(scan, sourceTabId, sendResponse).catch((error: unknown) =>
        sendResponse({ error: errorMessage(error) }),
      );

      return true;
    },
    "get-track-scan"(message, _sender, sendResponse) {
      getTrackScan(String(message.scanId))
        .then((scan) => sendResponse({ scan }))
        .catch(() => sendResponse({ scan: null }));

      return true;
    },
  });
}
