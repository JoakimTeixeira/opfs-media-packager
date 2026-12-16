import { validatedDocumentsRecord } from "./document-validation.ts";
import {
  mergeTopicCompanionDocuments,
  isExcalidrawUrl,
} from "../lib/materials/topic-assets.ts";
import { safeMediaUrl, validTabId } from "../lib/security/security.ts";
import { isTrustedTrackFrameSender } from "../lib/security/extension-messages.ts";
import type { ExternalRecord } from "../lib/security/external-values.ts";
import type {
  HiddenFrameProbe,
  PendingHiddenFrame,
  RuntimeMessageHandler,
  RuntimeMessageResponse,
  TabDetectionState,
} from "./types.ts";

interface FrameDocumentMessageDependencies {
  readonly hiddenFrameProbes: Map<string, HiddenFrameProbe>;
  readonly hiddenFrameKey: (tabId: number, frameId: number) => string;
  readonly recordPageSubtitles: (
    tabId: number,
    tracks: unknown,
    frameId?: number,
  ) => Promise<void>;
  readonly pendingHiddenFrameReady: Map<string, PendingHiddenFrame>;
  readonly originOfUrl: (url: string) => string;
  readonly handleExportFrameReady: (
    message: ExternalRecord,
    sender: chrome.runtime.MessageSender,
    sendResponse: RuntimeMessageResponse,
    tokenPrefix: string,
    allowedUrl: (url: string) => boolean,
  ) => false;
  readonly diagramFramePrefix: string;
  readonly slidesFramePrefix: string;
  readonly enqueueDetection: <Value>(
    task: () => Promise<Value>,
  ) => Promise<Value>;
  readonly synchronizePageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<TabDetectionState>;
  readonly setState: (tabId: number, state: TabDetectionState) => Promise<void>;
}

export function createFrameDocumentMessageHandlers({
  hiddenFrameProbes,
  hiddenFrameKey,
  recordPageSubtitles,
  pendingHiddenFrameReady,
  originOfUrl,
  handleExportFrameReady,
  diagramFramePrefix,
  slidesFramePrefix,
  enqueueDetection,
  synchronizePageState,
  setState,
}: FrameDocumentMessageDependencies): Readonly<
  Record<string, RuntimeMessageHandler>
> {
  return Object.freeze({
    "page-subtitle-tracks"(message, sender, sendResponse) {
      const tabId = sender.tab?.id;
      const frameId = sender.frameId ?? 0;

      const pageUrl =
        typeof message.pageUrl === "string"
          ? safeMediaUrl(message.pageUrl)
          : null;

      const frameProbe =
        validTabId(tabId) && frameId > 0
          ? hiddenFrameProbes.get(hiddenFrameKey(tabId, frameId))
          : null;

      if (!validTabId(tabId) || !pageUrl || sender.url !== pageUrl) {
        return false;
      }

      if (frameProbe && frameProbe.sourceUrl !== pageUrl) {
        return false;
      }

      chrome.tabs
        .get(tabId)
        .then(async (tab) => {
          const currentFrameProbe = hiddenFrameProbes.get(
            hiddenFrameKey(tabId, frameId),
          );

          if (
            frameProbe ? currentFrameProbe !== frameProbe : tab.url !== pageUrl
          ) {
            sendResponse({ ok: false });

            return false;
          }

          await recordPageSubtitles(tabId, message.tracks, frameId);

          return true;
        })
        .then((recorded) => {
          if (recorded) {
            sendResponse({ ok: true });
          }
        })
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
    "hidden-probe-frame-ready"(message, sender, sendResponse) {
      const probeId = message.probeId;

      if (
        sender.id !== chrome.runtime.id ||
        sender.tab?.id === undefined ||
        typeof probeId !== "string"
      ) {
        return;
      }

      const pending = pendingHiddenFrameReady.get(probeId);
      const senderOrigin = originOfUrl(sender.url || "");

      if (pending?.tabId !== sender.tab.id || !pending.origin) {
        sendResponse({ ok: false });

        return;
      }

      if (senderOrigin !== pending.origin) {
        sendResponse({ ok: false });

        return;
      }

      const frameId = sender.frameId;

      if (
        typeof frameId !== "number" ||
        !Number.isSafeInteger(frameId) ||
        frameId <= 0
      ) {
        sendResponse({ ok: false });

        return;
      }

      pending.resolve(frameId);
      sendResponse({ ok: true });
    },
    "diagram-frame-ready"(message, sender, sendResponse) {
      return handleExportFrameReady(
        message,
        sender,
        sendResponse,
        diagramFramePrefix,
        isExcalidrawUrl,
      );
    },
    "slides-frame-ready"(message, sender, sendResponse) {
      return handleExportFrameReady(
        message,
        sender,
        sendResponse,
        slidesFramePrefix,
        (rawUrl) => Boolean(safeMediaUrl(rawUrl)),
      );
    },
    "page-topic-documents"(message, sender, sendResponse) {
      const tabId = sender.tab?.id;

      if (
        !validTabId(tabId) ||
        !isTrustedTrackFrameSender(sender, chrome.runtime.id)
      ) {
        return false;
      }

      const documents = validatedDocumentsRecord(message.documents);

      if (!documents) {
        sendResponse({ ok: false });

        return false;
      }

      const pageUrl =
        typeof message.pageUrl === "string"
          ? safeMediaUrl(message.pageUrl)
          : null;

      if (
        !pageUrl ||
        pageUrl !== safeMediaUrl(message.sourceUrl) ||
        sender.url !== pageUrl
      ) {
        sendResponse({ ok: false });

        return false;
      }

      chrome.tabs
        .get(tabId)
        .then(async (tab) => {
          if (tab.url !== pageUrl) {
            return false;
          }

          await enqueueDetection(async () => {
            const currentTab = await chrome.tabs.get(tabId);

            if (currentTab.url !== pageUrl) {
              return;
            }

            const state = await synchronizePageState(tabId, pageUrl);

            const mergedDocuments = mergeTopicCompanionDocuments(
              state.documents,
              documents,
            );

            await setState(tabId, {
              ...state,
              ...(mergedDocuments ? { documents: mergedDocuments } : {}),
            });
          });

          return true;
        })
        .then((accepted) => sendResponse({ ok: accepted }))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
  });
}
