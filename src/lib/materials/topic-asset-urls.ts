import { safeMediaUrl } from "../security/security.ts";
import type { TopicFileAsset, TopicLinkAsset } from "./topic-assets.ts";
import { trimTrailingCharacters } from "../shared/text-normalization.ts";

const ACTIVE_STORAGE_BLOB_KEY_CAPTURE_INDEX = 3;

const ACTIVE_STORAGE_REPR_PATTERN =
  /^(.*)\/rails\/active_storage\/representations\/(redirect|proxy)\/([^/]+)\/[^/]+\/([^/]+)$/;

const ACTIVE_STORAGE_LEGACY_REPR_PATTERN =
  /^(.*)\/rails\/active_storage\/representations\/([^/]+)\/[^/]+\/([^/]+)$/;

const EXCALIDRAW_HOST_PATTERN = /(?:^|\.)excalidraw\.com$/i;

const NON_SLIDES_EXTENSION_PATTERN =
  /\.(?:pdf|png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i;

const TRACK_TOPIC_ROUTE_PATTERN =
  /^\/c\/.+\/lessons(?:\/|$)|^\/courses(?:\/|$)/i;

const EXCLUDED_SLIDES_HOST_PATTERN =
  /(?:^|\.)(?:github\.com|youtube\.com|youtu\.be|linkedin\.com|x\.com|twitter\.com|amazon\.com|npmjs\.com)$/i;

const SLIDES_ANCHOR_TITLE_PATTERN = /\b(?:slides?|apresenta[cç][aã]o|deck)\b/i;

type TopicAssetKind = TopicFileAsset["kind"] | TopicLinkAsset["kind"];

type AdditionalTopicAssetKind = "note" | "video";

type CanonicalTopicAssetKind = TopicAssetKind | AdditionalTopicAssetKind;

/**
 * Rewrites an ActiveStorage representation URL to its original blob URL while
 * preserving origin and mode, or returns null for non-representation URLs.
 */
export function activeStorageBlobUrl(rawUrl: string): string | null {
  const safe = safeMediaUrl(rawUrl);

  if (!safe) {
    return null;
  }

  const parsed = new URL(safe);
  const direct = ACTIVE_STORAGE_REPR_PATTERN.exec(parsed.pathname);

  if (direct) {
    return `${parsed.origin}${direct[1]}/rails/active_storage/blobs/${direct[2]}/${direct[ACTIVE_STORAGE_BLOB_KEY_CAPTURE_INDEX]}/${direct[4]}`;
  }

  const legacy = ACTIVE_STORAGE_LEGACY_REPR_PATTERN.exec(parsed.pathname);

  if (legacy) {
    return `${parsed.origin}${legacy[1]}/rails/active_storage/blobs/redirect/${legacy[2]}/${legacy[ACTIVE_STORAGE_BLOB_KEY_CAPTURE_INDEX]}`;
  }

  return null;
}

/**
 * Returns true for safe HTTP(S) URLs hosted on excalidraw.com or a subdomain.
 */
export function isExcalidrawUrl(rawUrl: string): boolean {
  const safe = safeMediaUrl(rawUrl);

  if (!safe) {
    return false;
  }

  return EXCALIDRAW_HOST_PATTERN.test(new URL(safe).hostname);
}

function isDeckLikePath(pathname: string): boolean {
  return (
    pathname === "/" || /\.html?$/i.test(pathname) || /\/slides/i.test(pathname)
  );
}

function isExcludedSlidesTarget(parsed: URL): boolean {
  if (parsed.protocol !== "https:") {
    return true;
  }

  if (isExcalidrawUrl(parsed.href)) {
    return true;
  }

  return (
    NON_SLIDES_EXTENSION_PATTERN.test(parsed.pathname) ||
    TRACK_TOPIC_ROUTE_PATTERN.test(parsed.pathname) ||
    EXCLUDED_SLIDES_HOST_PATTERN.test(parsed.hostname)
  );
}

const EXCALIDRAW_SLIDES_PATH_PATTERN = /^\/p\/(?:readonly\/)?[^/]+(?:\/|$)/i;

/**
 * Returns true for safe HTTPS Excalidraw presentation (`/p/...`) URLs.
 */
export function isExcalidrawSlidesUrl(rawUrl: string): boolean {
  const safe = safeMediaUrl(rawUrl);

  if (!safe) {
    return false;
  }

  const parsed = new URL(safe);

  return (
    parsed.protocol === "https:" &&
    isExcalidrawUrl(safe) &&
    EXCALIDRAW_SLIDES_PATH_PATTERN.test(parsed.pathname)
  );
}

function isNamedReadonlyExcalidrawDeck(
  parsed: URL,
  anchorTitle: string | undefined,
): boolean {
  return (
    isExcalidrawUrl(parsed.href) &&
    /^\/readonly\/[^/]+(?:\/|$)/i.test(parsed.pathname) &&
    Boolean(anchorTitle && SLIDES_ANCHOR_TITLE_PATTERN.test(anchorTitle))
  );
}

/**
 * Returns true when a safe HTTPS URL looks like an interactive slide deck
 * rather than a repo, video, track topic, or static binary asset.
 */
export function isSlidesDeckUrl(rawUrl: string, anchorTitle?: string): boolean {
  const safe = safeMediaUrl(rawUrl);

  if (!safe) {
    return false;
  }

  const parsed = new URL(safe);

  if (
    isExcalidrawSlidesUrl(safe) ||
    isNamedReadonlyExcalidrawDeck(parsed, anchorTitle)
  ) {
    return true;
  }

  if (isExcludedSlidesTarget(parsed)) {
    return false;
  }

  const slideParam = parsed.searchParams.get("slide");

  if (slideParam !== null && /^\d+$/.test(slideParam)) {
    return true;
  }

  return Boolean(
    anchorTitle &&
    SLIDES_ANCHOR_TITLE_PATTERN.test(anchorTitle) &&
    isDeckLikePath(parsed.pathname),
  );
}

function stripTrailingPathSlash(pathname: string): string {
  return pathname.length > 1 ? trimTrailingCharacters(pathname, "/") : pathname;
}

const VOLATILE_ASSET_QUERY_PARAM_EXACT = new Set([
  "expires",
  "signature",
  "key-pair-id",
  "policy",
  "token",
  "width",
  "w",
  "h",
  "height",
  "q",
  "quality",
  "auto",
  "fit",
  "format",
  "dpr",
  "fbclid",
  "gclid",
]);

function stripQueryParams(
  searchParams: URLSearchParams,
  shouldRemove: (paramName: string) => boolean,
): void {
  const keysToRemove = new Set<string>();

  for (const [key] of searchParams) {
    if (shouldRemove(key.toLowerCase())) {
      keysToRemove.add(key);
    }
  }

  for (const key of keysToRemove) {
    searchParams.delete(key);
  }
}

function isVolatileAssetQueryParam(name: string): boolean {
  return (
    name.startsWith("x-amz-") ||
    name.startsWith("utm_") ||
    VOLATILE_ASSET_QUERY_PARAM_EXACT.has(name)
  );
}

function isTrackingQueryParam(name: string): boolean {
  return (
    name.startsWith("utm_") ||
    name === "ref" ||
    name === "fbclid" ||
    name === "gclid"
  );
}

function normalizeActiveStorageBlobMode(pathname: string): string {
  return pathname.replace(
    /\/rails\/active_storage\/blobs\/(?:redirect|proxy)\//,
    "/rails/active_storage/blobs/",
  );
}

const NON_STATIC_DOCUMENT_KINDS: ReadonlySet<string> = new Set([
  "diagram",
  "slides",
  "note",
  "video",
]);

function normalizeSlidesParams(parsed: URL): void {
  const slideParam = parsed.searchParams.get("slide");

  if (slideParam !== null && /^\d+$/.test(slideParam)) {
    parsed.searchParams.delete("slide");
  }

  if (isExcalidrawSlidesUrl(parsed.href)) {
    parsed.searchParams.delete("startFrame");
  }
}

/**
 * Normalizes a topic document URL into a stable canonical key so identical
 * assets across topics (representations vs. blobs, trailing slashes, slide
 * query parameters) are deduplicated reliably.
 */
export function canonicalDocumentUrlKey(
  rawUrl: string,
  kind: CanonicalTopicAssetKind,
): string {
  const safe = safeMediaUrl(rawUrl);

  if (!safe) {
    return rawUrl.trim();
  }

  const isStaticAsset = !NON_STATIC_DOCUMENT_KINDS.has(kind);
  const normalized = isStaticAsset ? activeStorageBlobUrl(safe) || safe : safe;
  const parsed = new URL(normalized);

  parsed.pathname = stripTrailingPathSlash(parsed.pathname);

  if (isStaticAsset) {
    parsed.pathname = normalizeActiveStorageBlobMode(parsed.pathname);
    stripQueryParams(parsed.searchParams, isVolatileAssetQueryParam);
  }

  if (kind === "slides") {
    normalizeSlidesParams(parsed);
    parsed.hash = "";

    return parsed.href;
  }

  if (kind === "diagram") {
    stripQueryParams(parsed.searchParams, isTrackingQueryParam);

    if (parsed.hash.length <= 1) {
      parsed.hash = "";
    }

    return parsed.href;
  }

  parsed.hash = "";

  return parsed.href;
}

export function stringField(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function resolveSafeUrl(raw: unknown, pageUrl: string): string | null {
  const trimmed = stringField(raw);

  if (!trimmed) {
    return null;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return safeMediaUrl(
      trimmed.replace(/^https?:\/\//i, (scheme) => scheme.toLowerCase()),
    );
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//")) {
    return null;
  }

  const safePage = safeMediaUrl(pageUrl);

  if (!safePage) {
    return null;
  }

  return safeMediaUrl(new URL(trimmed, safePage).href);
}

export const PDF_EXTENSION_PATTERN = /\.pdf(?:$|[?#])/i;

export function basenameFromString(raw: string): string {
  if (!raw) {
    return "";
  }

  const last = raw.split(/[\\/]/).pop();

  return last ? last.trim() : "";
}

export function filenameFromUrl(url: string, fallback: string): string {
  const segment =
    new URL(url).pathname
      .split("/")
      .findLast((pathSegment) => pathSegment.length > 0) ?? "";

  if (!segment) {
    return fallback;
  }

  try {
    return basenameFromString(decodeURIComponent(segment)) || fallback;
  } catch {
    return basenameFromString(segment) || fallback;
  }
}
