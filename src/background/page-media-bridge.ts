import {
  externalRecord,
  type ExternalRecord,
  type ThrownValue,
} from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { isTrustedTrackSender } from "../lib/security/extension-messages.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import type {
  RuntimeMessageResponse,
  PageMediaResponse,
  PendingPageMediaRequest,
} from "./types.ts";

const MAX_PAGE_MEDIA_STATUS = 599;
const MAX_PAGE_MEDIA_BODY_BYTES = 24 * 1024 * 1024;

function isValidPageMediaResponse(
  response: ExternalRecord | null,
): response is ExternalRecord & PageMediaResponse {
  if (!response) {
    return false;
  }

  if (typeof response.status !== "number") {
    return false;
  }

  if (!Number.isInteger(response.status)) {
    return false;
  }

  if (response.status < 0 || response.status > MAX_PAGE_MEDIA_STATUS) {
    return false;
  }

  if (typeof response.body !== "string") {
    return false;
  }

  return response.body.length <= MAX_PAGE_MEDIA_BODY_BYTES;
}

export function createPageMediaBridge() {
  const pageMediaRequests = new Map<string, PendingPageMediaRequest>();

  async function fetchFromTrackPage(
    tabId: number,
    url: string,
    responseType: "text" | "bytes",
    timeoutMs = 30000,
  ): Promise<PageMediaResponse> {
    const safeUrl = safeMediaUrl(url);
    const tab = await chrome.tabs.get(tabId).catch(() => null);

    if (!safeUrl || !isTrackPage(tab?.url)) {
      throw new Error("The signed-in track tab is no longer available.");
    }

    const requestId = crypto.randomUUID();

    return new Promise<PageMediaResponse>((resolve, reject) => {
      const timeout = setTimeout(() => {
        pageMediaRequests.delete(requestId);
        reject(new Error("The signed-in track tab did not respond."));
      }, timeoutMs);

      pageMediaRequests.set(requestId, { resolve, reject, timeout, tabId });

      chrome.tabs
        .sendMessage(
          tabId,
          {
            type: "fetch-media-from-page",
            requestId,
            responseType,
            url: safeUrl,
          },
          { frameId: 0 },
        )
        .catch((error: ThrownValue) => {
          clearTimeout(timeout);
          pageMediaRequests.delete(requestId);
          reject(error);
        });
    });
  }

  function handlePageMediaResult(
    message: ExternalRecord,
    sender: chrome.runtime.MessageSender,
    sendResponse: RuntimeMessageResponse,
  ): void {
    if (
      sender.tab?.id === undefined ||
      !isTrustedTrackSender(sender, chrome.runtime.id)
    ) {
      return;
    }

    const requestId =
      typeof message.requestId === "string" ? message.requestId : "";

    const pending = pageMediaRequests.get(requestId);
    const response = externalRecord(message.response);

    if (
      pending?.tabId === undefined ||
      pending.tabId !== sender.tab.id ||
      !isValidPageMediaResponse(response)
    ) {
      sendResponse({ ok: false });

      return;
    }

    clearTimeout(pending.timeout);
    pageMediaRequests.delete(requestId);
    pending.resolve({ status: response.status, body: response.body });
    sendResponse({ ok: true });
  }

  return Object.freeze({ fetchFromTrackPage, handlePageMediaResult });
}
