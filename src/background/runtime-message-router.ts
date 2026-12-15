import {
  externalRecord,
  type ExternalValue,
} from "../lib/security/external-values.ts";
import { safeMediaUrl, validTabId } from "../lib/security/security.ts";
import { isTrustedExtensionSender } from "../lib/security/extension-messages.ts";
import type { RuntimeMessageHandler } from "./types.ts";

interface RuntimeMessageGroups {
  readonly detection: Readonly<Record<string, RuntimeMessageHandler>>;
  readonly downloadRequests: Readonly<Record<string, RuntimeMessageHandler>>;
  readonly frameDocuments: Readonly<Record<string, RuntimeMessageHandler>>;
  readonly trackProbes: Readonly<Record<string, RuntimeMessageHandler>>;
  readonly trackScans: Readonly<Record<string, RuntimeMessageHandler>>;
  readonly trackDownloads: Readonly<Record<string, RuntimeMessageHandler>>;
  readonly extensionOrigin: string;
  readonly authorizeDownloadMedia: (download: {
    readonly url: string;
    readonly sourceUrl?: string;
  }) => Promise<void>;
}

const extensionOnlyMessages = new Set([
  "list-detections",
  "clear-detections",
  "open-download",
  "authorize-download-media",
  "register-download-target",
  "release-download-target",
  "take-download-request",
  "fetch-source-media",
  "start-track-scan",
  "get-track-scan",
  "open-track-download",
  "take-track-download",
  "complete-track-download-topic",
  "update-track-download-preferences",
  "set-download-tab-keepalive",
  "export-diagram-svg",
  "export-slides-pdf",
]);

export function registerRuntimeMessageRouter({
  detection,
  downloadRequests,
  frameDocuments,
  trackProbes,
  trackScans,
  trackDownloads,
  extensionOrigin,
  authorizeDownloadMedia,
}: RuntimeMessageGroups): void {
  const handlers: Readonly<Record<string, RuntimeMessageHandler>> =
    Object.freeze({
      ...detection,
      ...downloadRequests,
      ...frameDocuments,
      ...trackProbes,
      ...trackScans,
      ...trackDownloads,
      "authorize-download-media"(message, _sender, sendResponse) {
        const url = safeMediaUrl(message.url);
        const sourceUrl = safeMediaUrl(message.sourceUrl) || "";

        if (!url) {
          sendResponse({ ok: false });

          return false;
        }

        authorizeDownloadMedia({ url, sourceUrl })
          .then(() => sendResponse({ ok: true }))
          .catch(() => sendResponse({ ok: false }));

        return true;
      },
      "set-download-tab-keepalive"(message, sender, sendResponse) {
        const tabId = sender.tab?.id;

        if (!validTabId(tabId)) {
          sendResponse({ ok: false });

          return false;
        }

        chrome.tabs
          .update(tabId, { autoDiscardable: message.keepAlive !== true })
          .then(() => sendResponse({ ok: true }))
          .catch(() => sendResponse({ ok: false }));

        return true;
      },
    });

  chrome.runtime.onMessage.addListener(
    (rawMessage: ExternalValue, sender, sendResponse) => {
      const message = externalRecord(rawMessage);

      if (!message || typeof message.type !== "string") {
        return;
      }

      if (
        extensionOnlyMessages.has(message.type) &&
        !isTrustedExtensionSender(sender, chrome.runtime.id, extensionOrigin)
      ) {
        sendResponse({ error: "Untrusted extension message." });

        return;
      }

      const handler = Object.prototype.hasOwnProperty.call(
        handlers,
        message.type,
      )
        ? handlers[message.type]
        : undefined;

      return handler ? handler(message, sender, sendResponse) : undefined;
    },
  );
}
