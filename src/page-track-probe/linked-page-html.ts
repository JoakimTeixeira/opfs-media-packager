import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import { isStoryboardSubtitleUrl } from "../lib/subtitles/subtitle-tracks.ts";
import {
  cleanCandidateUrl,
  decodeHtmlEntities,
  extractPropsTitle,
  extractTitleFromHtml,
  isObjectRecord,
  isSafeHttpsUrl,
  scoreLinkedVideoUrl,
  scoreManifestUrl,
  tryParseJson,
} from "./link-extraction.ts";
import {
  extractMediaFromJson,
  m3u8Pattern,
  subtitlePattern,
} from "./media-extraction.ts";
import { extractDocumentsFromPayload } from "./topic-payload.ts";
import type { LinkedHtmlResult, PropsMediaAndTitle } from "./types.ts";

const MAX_PROPS_ATTRIBUTE_LENGTH = 4_000_000;
const MINIMUM_IFRAME_SCORE = 32;

function hasHtmlVideoPlayerMarker(html: string): boolean {
  return /<(?:video|media-theme|hls-video|mux-video)\b|data-component=["']VideoPlayer["']/i.test(
    html,
  );
}

function extractPropsMediaAndTitle(
  html: string,
  pageUrl: string,
): PropsMediaAndTitle {
  const entries = [...html.matchAll(/data-props=(["'])([\s\S]*?)\1/gi)]
    .filter(
      (match) =>
        Boolean(match[2]) && match[2].length <= MAX_PROPS_ATTRIBUTE_LENGTH,
    )
    .map((match) => tryParseJson(decodeHtmlEntities(match[2])))
    .filter(isObjectRecord);

  const mediaResults = entries.map(extractMediaFromJson);

  const mediaUrl =
    mediaResults.map((item) => item.mediaUrl).find(Boolean) || "";

  const subtitles = mediaResults.flatMap((item) => [...item.subtitles]);
  const title = entries.map(extractPropsTitle).find(Boolean) || "";

  const documents =
    entries
      .map((entry) => extractDocumentsFromPayload(entry, title, pageUrl))
      .find((item): item is TopicCompanionDocuments => item !== null) || null;

  return Object.freeze({ mediaUrl, subtitles, title, documents });
}

export function extractLinkedHtmlResult(
  rawHtml: string,
  pageUrl: string,
): LinkedHtmlResult {
  const propsResult = extractPropsMediaAndTitle(rawHtml, pageUrl);
  const html = decodeHtmlEntities(rawHtml);

  const manifests = [
    ...(propsResult.mediaUrl ? [propsResult.mediaUrl] : []),
    ...[...html.matchAll(m3u8Pattern)]
      .map((match) => cleanCandidateUrl(match[0]))
      .filter(isSafeHttpsUrl),
  ].sort((left, right) => scoreManifestUrl(right) - scoreManifestUrl(left));

  const linkedTitle = propsResult.title || extractTitleFromHtml(rawHtml);

  if (manifests.length) {
    const htmlSubtitles = [...html.matchAll(subtitlePattern)]
      .map((match) => cleanCandidateUrl(match[0]))
      .filter((url) => isSafeHttpsUrl(url) && !isStoryboardSubtitleUrl(url))
      .map((url) => Object.freeze({ url, language: "", label: "" }));

    const subtitles = [...propsResult.subtitles, ...htmlSubtitles]
      .filter(
        (track, index, all) =>
          all.findIndex((other) => other.url === track.url) === index,
      )
      .slice(0, 10);

    return Object.freeze({
      stream: Object.freeze({
        url: "",
        mediaUrl: manifests[0],
        subtitles: Object.freeze(subtitles),
        linkedTitle,
        sourceUrl: pageUrl,
        ...(propsResult.documents ? { documents: propsResult.documents } : {}),
      }),
      iframeUrl: "",
      rateLimited: false,
    });
  }

  const iframeMatch = /<iframe[^>]+src=["'](https:\/\/[^"']+)["']/i.exec(html);

  const iframeUrl =
    iframeMatch &&
    scoreLinkedVideoUrl(iframeMatch[1], pageUrl) >= MINIMUM_IFRAME_SCORE
      ? cleanCandidateUrl(iframeMatch[1])
      : "";

  if (!iframeUrl && propsResult.documents && !hasHtmlVideoPlayerMarker(html)) {
    return Object.freeze({
      stream: Object.freeze({
        url: "",
        mediaUrl: "",
        subtitles: Object.freeze([]),
        linkedTitle,
        sourceUrl: pageUrl,
        documents: propsResult.documents,
      }),
      iframeUrl: "",
      rateLimited: false,
    });
  }

  return Object.freeze({ stream: null, iframeUrl, rateLimited: false });
}
