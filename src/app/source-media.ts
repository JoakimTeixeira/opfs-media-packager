import { fetchDirectMedia as fetchDirectMediaRequest } from "../lib/media/media-request.ts";
import { safeMediaUrl } from "../lib/security/security.ts";

const HTTP_SUCCESS_STATUS_MINIMUM = 200;
const HTTP_SUCCESS_STATUS_EXCLUSIVE_MAXIMUM = 300;

interface SourcePageFetchResponse {
  readonly handled: boolean;
  readonly status: number;
  readonly body: string;
  readonly error?: string;
}

interface SourcePageContext {
  readonly tabId: number | null;
  readonly url: string;
}

function isApiTrackSource(value: string): boolean {
  try {
    return /\/courses\//i.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

function isSameOriginUrl(targetUrl: string, sourceUrl: string): boolean {
  try {
    return (
      Boolean(sourceUrl) &&
      new URL(targetUrl).origin === new URL(sourceUrl).origin
    );
  } catch {
    return false;
  }
}

function bytesFromBase64(value: string): Uint8Array {
  const binary = atob(value);

  return Uint8Array.from(binary, (character) => character.codePointAt(0) ?? 0);
}

export function createSourceMediaService(
  getSourcePage: () => SourcePageContext,
) {
  async function fetchFromSourcePage(
    url: string,
    responseType: "text" | "bytes",
    allowSameOrigin = false,
  ): Promise<SourcePageFetchResponse | null> {
    const sourcePage = getSourcePage();

    if (!Number.isSafeInteger(sourcePage.tabId)) {
      return null;
    }

    const canUseSourceTab =
      isApiTrackSource(sourcePage.url) ||
      (allowSameOrigin && isSameOriginUrl(url, sourcePage.url));

    if (!canUseSourceTab) {
      return null;
    }

    const message = {
      type: "fetch-source-media",
      sourceTabId: sourcePage.tabId,
      url,
      responseType,
    };

    const response = await chrome.runtime.sendMessage<
      typeof message,
      SourcePageFetchResponse | undefined
    >(message);

    if (!response?.handled) {
      return null;
    }

    if (response.error) {
      throw new Error(response.error);
    }

    return response;
  }

  function fetchDirectMedia(
    mediaUrl: string,
    signal: AbortSignal,
    headers?: HeadersInit,
  ): Promise<Response> {
    return fetchDirectMediaRequest({
      mediaUrl,
      sourcePageUrl: getSourcePage().url,
      signal,
      headers,
    });
  }

  async function fetchText(url: string, signal: AbortSignal): Promise<string> {
    const safeUrl = safeMediaUrl(url);

    if (!safeUrl) {
      throw new Error("Unsafe manifest URL.");
    }

    const sourceResponse = await fetchFromSourcePage(safeUrl, "text");

    if (sourceResponse) {
      if (
        sourceResponse.status >= HTTP_SUCCESS_STATUS_MINIMUM &&
        sourceResponse.status < HTTP_SUCCESS_STATUS_EXCLUSIVE_MAXIMUM
      ) {
        return sourceResponse.body;
      }

      throw new Error(
        `Manifest request failed: HTTP ${sourceResponse.status}.`,
      );
    }

    const response = await fetchDirectMedia(safeUrl, signal);

    if (!response.ok) {
      throw new Error(`Manifest request failed: HTTP ${response.status}.`);
    }

    return response.text();
  }

  return Object.freeze({
    bytesFromBase64,
    fetchDirectMedia,
    fetchFromSourcePage,
    fetchText,
    isSameOriginUrl,
  });
}
