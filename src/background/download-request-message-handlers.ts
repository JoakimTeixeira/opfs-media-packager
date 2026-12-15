import { validatedDocumentsRecord } from "./document-validation.ts";
import {
  externalRecord,
  type ExternalValue,
  type ThrownValue,
} from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import {
  validatedDownloadRequest,
  type ValidatedDownloadRequest,
} from "../lib/security/extension-messages.ts";
import type { PageMediaResponse, RuntimeMessageHandler } from "./types.ts";

interface DownloadRequestMessageDependencies {
  readonly isAllowedDownloadTargetUrl: (
    url: ExternalValue,
    extensionOrigin: string,
  ) => url is string;
  readonly isSafeDownloadTarget: (value: ExternalValue) => value is string;
  readonly pendingDownloadTargets: Map<string, string>;
  readonly extensionOrigin: string;
  readonly authorizeDownloadMedia: (
    download: ValidatedDownloadRequest,
  ) => Promise<void>;
  readonly validTabId: (value: ExternalValue) => value is number;
  readonly fetchFromTrackPage: (
    tabId: number,
    mediaUrl: string,
    responseType: "text" | "bytes",
  ) => Promise<PageMediaResponse>;
  readonly errorMessage: (error: ThrownValue, fallback?: string) => string;
  readonly handlePageMediaResult: RuntimeMessageHandler;
}

export function createDownloadRequestHandlers({
  isAllowedDownloadTargetUrl,
  isSafeDownloadTarget,
  pendingDownloadTargets,
  extensionOrigin,
  authorizeDownloadMedia,
  validTabId,
  fetchFromTrackPage,
  errorMessage,
  handlePageMediaResult,
}: DownloadRequestMessageDependencies): Readonly<
  Record<string, RuntimeMessageHandler>
> {
  return Object.freeze({
    "open-download"(message, _sender, sendResponse) {
      const download = validatedDownloadRequest(message.download);

      if (!download) {
        sendResponse({ error: "Invalid media URL." });

        return false;
      }

      const documents = validatedDocumentsRecord(
        externalRecord(message.download)?.documents,
      );

      const storedDownload = documents
        ? Object.freeze({ ...download, documents })
        : download;

      const downloadRequestId = crypto.randomUUID();

      chrome.storage.session
        .set({ [`download-request:${downloadRequestId}`]: storedDownload })
        .then(async () => {
          if (download.url) {
            await authorizeDownloadMedia(download);
          }

          await chrome.tabs.create({
            url: chrome.runtime.getURL(
              `src/index.html?download-request=${downloadRequestId}`,
            ),
          });

          sendResponse({ ok: true });
        })
        .catch((error: ThrownValue) =>
          sendResponse({
            error: errorMessage(error, "Could not open download."),
          }),
        );

      return true;
    },
    "register-download-target"(message, _sender, sendResponse) {
      const url = message.url;
      const filename = message.filename;

      if (
        !isAllowedDownloadTargetUrl(url, extensionOrigin) ||
        !isSafeDownloadTarget(filename)
      ) {
        sendResponse({ error: "Invalid download target." });

        return false;
      }

      pendingDownloadTargets.set(url, filename);
      sendResponse({ ok: true });

      return false;
    },
    "release-download-target"(message, _sender, sendResponse) {
      const url = message.url;

      if (!isAllowedDownloadTargetUrl(url, extensionOrigin)) {
        sendResponse({ error: "Invalid download target." });

        return false;
      }

      pendingDownloadTargets.delete(url);
      sendResponse({ ok: true });

      return false;
    },
    "take-download-request"(message, _sender, sendResponse) {
      const key = `download-request:${String(message.downloadRequestId)}`;

      chrome.storage.session
        .get(key)
        .then(async (stored) => {
          const download =
            (stored[key] as ValidatedDownloadRequest | undefined) || null;

          if (download) {
            await chrome.storage.session.set({
              [key]: { ...download, autoStart: false },
            });
          }

          sendResponse({ download });
        })
        .catch(() => sendResponse({ download: null }));

      return true;
    },
    "fetch-source-media"(message, _sender, sendResponse) {
      const sourceTabId = message.sourceTabId;
      const mediaUrl = safeMediaUrl(message.url);
      const responseType = message.responseType;

      if (
        !validTabId(sourceTabId) ||
        !mediaUrl ||
        (responseType !== "text" && responseType !== "bytes")
      ) {
        sendResponse({ error: "Invalid page media request.", handled: true });

        return false;
      }

      fetchFromTrackPage(sourceTabId, mediaUrl, responseType)
        .then((response) => sendResponse({ ...response, handled: true }))
        .catch((error: ThrownValue) =>
          sendResponse({
            error: errorMessage(
              error,
              "Could not use the signed-in track tab.",
            ),
            handled: true,
          }),
        );

      return true;
    },
    "page-media-result": handlePageMediaResult,
  });
}
