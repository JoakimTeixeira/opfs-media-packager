import { fetchDirectMedia as fetchDirectMediaRequest } from "../lib/media/media-request.ts";
import { safeMediaUrl } from "../lib/security/security.ts";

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

export function createSourceMediaService(
  getSourcePage: () => SourcePageContext,
) {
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

    const response = (await chrome.runtime.sendMessage({
      type: "fetch-source-media",
      sourceTabId: sourcePage.tabId,
      url,
      responseType,
    })) as SourcePageFetchResponse | undefined;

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
      if (sourceResponse.status >= 200 && sourceResponse.status < 300) {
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

  function bytesFromBase64(value: string): Uint8Array {
    const binary = atob(value);

  return Uint8Array.from(binary, (character) => character.codePointAt(0) ?? 0);
  }

  return Object.freeze({
    bytesFromBase64,
    fetchDirectMedia,
    fetchFromSourcePage,
    fetchText,
    isSameOriginUrl,
  });
}
