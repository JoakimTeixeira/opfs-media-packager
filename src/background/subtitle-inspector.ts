import {
  languageInUrl,
  transcriptMetadataFields,
  bytesFromBase64,
} from "../background-media.ts";
import { languageInText } from "../lib/subtitles/subtitle-language.ts";
import { decodeSubtitleBytes } from "../lib/subtitles/subtitle-encoding.ts";
import {
  hasSpokenSubtitleCues,
  isStoryboardSubtitleUrl,
  isTranscriptMetadataUrl,
} from "../lib/subtitles/subtitle-tracks.ts";
import { safeMediaUrl, validTabId } from "../lib/security/security.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import type { PageMediaResponse } from "./types.ts";

const PAGE_SUBTITLE_FETCH_TIMEOUT_MS = 4000;
const HTTP_SUCCESS_STATUS_MINIMUM = 200;
const HTTP_SUCCESS_STATUS_EXCLUSIVE_MAXIMUM = 300;

function hasSubtitleCues(text: string): boolean {
  return hasSpokenSubtitleCues(text);
}

interface SubtitleInspectorDependencies {
  readonly fetchMediaResponse: (
    safeUrl: string,
    sourceUrl: string,
    method?: "GET" | "HEAD",
  ) => Promise<Response | null>;
  readonly fetchFromTrackPage: (
    tabId: number,
    url: string,
    responseType: "text" | "bytes",
    timeoutMs?: number,
  ) => Promise<PageMediaResponse>;
}

export function createSubtitleInspector({
  fetchMediaResponse,
  fetchFromTrackPage,
}: SubtitleInspectorDependencies) {
  interface InspectedSubtitle {
    readonly language: string;
    readonly resolvedUrl?: string;
  }

  async function fetchSubtitleText(
    safeUrl: string,
    sourceUrl: string,
    sourceTabId: number | null = null,
  ): Promise<string> {
    const response = await fetchMediaResponse(safeUrl, sourceUrl, "GET");

    if (response?.ok) {
      return decodeSubtitleBytes(new Uint8Array(await response.arrayBuffer()));
    }

    if (!validTabId(sourceTabId) || !isTrackPage(sourceUrl)) {
      return "";
    }

    const pageResponse = await fetchFromTrackPage(
      sourceTabId,
      safeUrl,
      "bytes",
      PAGE_SUBTITLE_FETCH_TIMEOUT_MS,
    ).catch(() => null);

    if (
      !pageResponse ||
      pageResponse.status < HTTP_SUCCESS_STATUS_MINIMUM ||
      pageResponse.status >= HTTP_SUCCESS_STATUS_EXCLUSIVE_MAXIMUM ||
      !pageResponse.body
    ) {
      return "";
    }

    try {
      return decodeSubtitleBytes(bytesFromBase64(pageResponse.body));
    } catch {
      return "";
    }
  }

  async function inspectTranscriptEndpoint(
    safeUrl: string,
    content: string,
    fallbackText: string,
    sourceUrl: string,
    sourceTabId: number | null,
  ): Promise<InspectedSubtitle | null> {
    const meta = transcriptMetadataFields(content);

    if (
      !meta?.resolvedUrl ||
      meta.resolvedUrl === safeUrl ||
      isStoryboardSubtitleUrl(meta.resolvedUrl)
    ) {
      return null;
    }

    if (meta.language) {
      return { language: meta.language, resolvedUrl: meta.resolvedUrl };
    }

    const target = await inspectSubtitle(
      meta.resolvedUrl,
      fallbackText,
      sourceUrl,
      sourceTabId,
    );

    return target ? { ...target, resolvedUrl: meta.resolvedUrl } : null;
  }

  async function inspectSubtitle(
    url: string,
    fallbackText = "",
    sourceUrl = "",
    sourceTabId: number | null = null,
  ): Promise<InspectedSubtitle | null> {
    const safeUrl = safeMediaUrl(url);

    if (!safeUrl || isStoryboardSubtitleUrl(safeUrl)) {
      return null;
    }

    const fromUrl = languageInUrl(safeUrl);
    const fallbackLanguage = languageInText(fallbackText);
    const content = await fetchSubtitleText(safeUrl, sourceUrl, sourceTabId);

    if (!content) {
      return { language: fromUrl || fallbackLanguage || "Subtitle" };
    }

    if (
      isTranscriptMetadataUrl(safeUrl) &&
      content.trimStart().startsWith("{")
    ) {
      return inspectTranscriptEndpoint(
        safeUrl,
        content,
        fallbackText,
        sourceUrl,
        sourceTabId,
      );
    }

    if (!hasSubtitleCues(content)) {
      return null;
    }

    const language =
      fromUrl || languageInText(content) || fallbackLanguage || "Subtitle";

    return { language };
  }

  return Object.freeze({ inspectSubtitle });
}
