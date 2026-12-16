
import { scoreLinkedVideoUrl as scoreSharedLinkedVideoUrl } from "../lib/materials/linked-video.ts";
import {
  removeHtmlTags,
  removeTrailingSiteSuffix,
  trimTrailingCharacters,
} from "../lib/shared/text-normalization.ts";

const absoluteUrlPattern = /https:\/\/[^\s"'<>\\]+/gi;

const relativeTrackLinkPattern =
  /(?:href=["']|["'])(\/(?:c\/[^/"'<>\\s]+\/[^"'<>\\s]+|courses\/[^"'<>\\s]+))["']/gi;

const ignoredLinkKeys = new Set([
  "next_lesson_url",
  "previous_lesson_url",
  "prev_lesson_url",
  "next_lesson",
  "previous_lesson",
  "prev_lesson",
  "course_url",
  "space_url",
  "community_url",
  "canonical_url",
  "share_url",
  "avatar_url",
  "thumbnail_url",
  "cover_image_url",
  "image_url",
  "icon_url",
  "author",
  "user",
  "creator",
  "member",
  "comments",
  "sections",
]);

const HLS_PATH_SCORE = 5;
const QUALITY_PATH_PENALTY = -3;
const MAX_LINKED_URL_CANDIDATES = 5;
const MAX_JSON_LINK_SEARCH_VISITS = 5000;

export function isObjectRecord(
  value: unknown,
): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object");
}

export function tryParseUrl(value: string, base = location.href): URL | null {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

export function tryParseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function isSafeHttpsUrl(value: string): boolean {
  const parsed = tryParseUrl(value);

  return Boolean(
    parsed?.protocol === "https:" && !parsed.username && !parsed.password,
  );
}

export function embeddedMediaUrl(value: unknown): string {
  if (!isObjectRecord(value)) {
    return "";
  }

  const match = Object.entries(value).find(
    ([key, candidate]) =>
      /^video_url_[a-z0-9_]+$/i.test(key) &&
      typeof candidate === "string" &&
      candidate.length > 0,
  );

  return typeof match?.[1] === "string" ? match[1] : "";
}

export function scoreManifestUrl(url: string): number {
  return (
    (/playlist\.m3u8|master\.m3u8/i.test(url) ? 10 : 0) +
    (/\/hls\//i.test(url) ? HLS_PATH_SCORE : 0) +
    (/\/\d{3,4}p\//i.test(url) ? QUALITY_PATH_PENALTY : 0)
  );
}

export function decodeHtmlEntities(value: string): string {
  return value
    .replaceAll(String.raw`\/`, "/")
    .replaceAll(String.raw`\u0026`, "&")
    .replaceAll(String.raw`\u002F`, "/")
    .replaceAll(String.raw`\u002f`, "/")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

export function cleanCandidateUrl(value: string): string {
  return trimTrailingCharacters(decodeHtmlEntities(value), "),.;");
}

export function scoreLinkedVideoUrl(
  candidate: string,
  currentUrl: string,
): number {
  const cleaned = cleanCandidateUrl(candidate);

  if (!isSafeHttpsUrl(cleaned)) {
    return 0;
  }

  return scoreSharedLinkedVideoUrl(cleaned, currentUrl);
}

export function extractLinkedUrlsFromText(
  text: string,
  currentUrl: string,
): string[] {
  if (!text) {
    return [];
  }

  const normalized = decodeHtmlEntities(text);
  const scored = new Map<string, number>();

  const consider = (raw: string): void => {
    const parsed = tryParseUrl(cleanCandidateUrl(raw), location.origin);

    if (!parsed) {
      return;
    }

    const score = scoreLinkedVideoUrl(parsed.href, currentUrl);

    if (score > 0 && score > (scored.get(parsed.href) || 0)) {
      scored.set(parsed.href, score);
    }
  };

  for (const match of normalized.matchAll(absoluteUrlPattern)) {
    consider(match[0]);
  }

  for (const match of normalized.matchAll(relativeTrackLinkPattern)) {
    consider(match[1]);
  }

  return topScoredUrls(scored);
}

function topScoredUrls(scored: ReadonlyMap<string, number>): string[] {
  return [...scored.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([url]) => url)
    .slice(0, MAX_LINKED_URL_CANDIDATES);
}

function childValuesSkippingIgnoredKeys(node: object): unknown[] {
  if (Array.isArray(node)) {
    return [...node].reverse();
  }

  return Object.entries(node as Record<string, unknown>)
    .filter(([key]) => !ignoredLinkKeys.has(key.toLowerCase()))
    .map(([, value]) => value);
}

function scoreLinkedUrlsInString(
  text: string,
  currentUrl: string,
  scored: Map<string, number>,
): void {
  if (
    !text.includes("https://") &&
    !text.includes("/c/") &&
    !text.includes("/courses/")
  ) {
    return;
  }

  for (const url of extractLinkedUrlsFromText(text, currentUrl)) {
    const score = scoreLinkedVideoUrl(url, currentUrl);

    if (score > (scored.get(url) || 0)) {
      scored.set(url, score);
    }
  }
}

export function extractLinkedUrlsFromJson(
  root: unknown,
  currentUrl: string,
): string[] {
  const scored = new Map<string, number>();
  const stack: unknown[] = [root];
  const cursor = { visited: 0 };

  while (stack.length && cursor.visited < MAX_JSON_LINK_SEARCH_VISITS) {
    cursor.visited += 1;
    const current = stack.pop();

    if (!current) {
      continue;
    }

    if (typeof current === "string") {
      scoreLinkedUrlsInString(current, currentUrl, scored);
      continue;
    }

    if (typeof current === "object") {
      stack.push(...childValuesSkippingIgnoredKeys(current));
    }
  }

  return topScoredUrls(scored);
}

export function cleanLinkedPageTitle(rawTitle: string): string {
  const cleaned = removeHtmlTags(decodeHtmlEntities(String(rawTitle || "")))
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return "";
  }

  return removeTrailingSiteSuffix(cleaned).trim() || cleaned;
}

export function extractTitleFromHtml(html: string): string {
  const ogTitle =
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(
      html,
    ) ||
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i.exec(
      html,
    );

  if (ogTitle?.[1]) {
    return cleanLinkedPageTitle(ogTitle[1]);
  }

  const headingMatch = /<h1[^>]*>([\s\S]{1,300}?)<\/h1>/i.exec(html);

  if (headingMatch?.[1]) {
    return cleanLinkedPageTitle(headingMatch[1]);
  }

  const titleTag = /<title[^>]*>([\s\S]{1,300}?)<\/title>/i.exec(html);

  if (titleTag?.[1]) {
    return cleanLinkedPageTitle(titleTag[1]);
  }

  return "";
}

export function extractPropsTitle(
  parsed: Record<string, unknown>,
): string {
  const post = isObjectRecord(parsed.post) ? parsed.post : null;
  const item = isObjectRecord(parsed.lesson) ? parsed.lesson : null;

  const candidate =
    [
      post?.name,
      post?.title,
      item?.name,
      item?.title,
      parsed.name,
      parsed.title,
    ].find(Boolean) || "";

  return typeof candidate === "string" && candidate.trim()
    ? cleanLinkedPageTitle(candidate)
    : "";
}
