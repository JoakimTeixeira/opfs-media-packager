import { safeHttpsUrl } from "../security/security.ts";

const VIMEO_PLAYER_HOST = /^player\.vimeo\.com$/i;
const VIMEO_PUBLIC_HOST = /^(?:www\.)?vimeo\.com$/i;
const IFRAMELY_HOST = /^(?:www\.)?iframely\.net$/i;
const VIMEO_VIDEO_ID = /^\/(?:video\/)?(\d+)(?:\/([a-f0-9]+))?/i;
const VIMEO_SHARE_PATH = /^\/share\/([a-f0-9-]{8,64})\/?$/i;
const BUNNY_PLAYER_HOST = /^(?:player|iframe)\.mediadelivery\.net$/i;

const BUNNY_PLAYER_PATH =
  /^\/embed\/\d+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i;

export function isBunnyPlayerUrl(value: unknown): boolean {
  const parsed = safeHttpsUrl(value);

  return Boolean(
    parsed &&
    BUNNY_PLAYER_HOST.test(parsed.hostname) &&
    BUNNY_PLAYER_PATH.test(parsed.pathname),
  );
}

function normalizeVimeoVideoUrl(parsed: URL): string | null {
  const videoMatch = VIMEO_VIDEO_ID.exec(parsed.pathname);

  if (!videoMatch) {
    return null;
  }

  const target = new URL(`https://player.vimeo.com/video/${videoMatch[1]}`);
  const hashParam = parsed.searchParams.get("h") || videoMatch[2] || "";
  const appId = parsed.searchParams.get("app_id") || "";

  if (hashParam) {
    target.searchParams.set("h", hashParam);
  }

  if (appId) {
    target.searchParams.set("app_id", appId);
  }

  return target.href;
}

function normalizeVimeoShareUrl(parsed: URL): string | null {
  if (!VIMEO_PUBLIC_HOST.test(parsed.hostname)) {
    return null;
  }

  const shareMatch = VIMEO_SHARE_PATH.exec(parsed.pathname);

  if (!shareMatch) {
    return null;
  }

  const target = new URL(`https://vimeo.com/share/${shareMatch[1]}`);
  const hashParam = parsed.searchParams.get("h") || "";

  if (hashParam) {
    target.searchParams.set("h", hashParam);
  }

  return target.href;
}

function normalizeVimeoTargetUrl(parsed: URL): string | null {
  if (
    !VIMEO_PLAYER_HOST.test(parsed.hostname) &&
    !VIMEO_PUBLIC_HOST.test(parsed.hostname)
  ) {
    return null;
  }

  return normalizeVimeoVideoUrl(parsed) ?? normalizeVimeoShareUrl(parsed);
}

function unwrapIframelyTarget(parsed: URL): string | null {
  if (
    !IFRAMELY_HOST.test(parsed.hostname) ||
    !/^\/api\/iframe\/?$/i.test(parsed.pathname)
  ) {
    return null;
  }

  const innerUrl = parsed.searchParams.get("url");

  if (!innerUrl) {
    return null;
  }

  const innerParsed = safeHttpsUrl(innerUrl);

  return innerParsed ? normalizeVimeoTargetUrl(innerParsed) : null;
}

/** Normalizes a supported embedded iframe video player or wrapper URL into canonical HTTPS. */
export function normalizeEmbedPlayerUrl(value: unknown): string | null {
  const parsed = safeHttpsUrl(value);

  if (!parsed) {
    return null;
  }

  if (isBunnyPlayerUrl(parsed.href)) {
    return parsed.href;
  }

  const vimeoTarget = normalizeVimeoTargetUrl(parsed);

  if (vimeoTarget) {
    return vimeoTarget;
  }

  const wrappedTarget = unwrapIframelyTarget(parsed);

  if (!wrappedTarget) {
    return null;
  }

  if (VIMEO_PLAYER_HOST.test(new URL(wrappedTarget).hostname)) {
    return wrappedTarget;
  }

  const apiKey = parsed.searchParams.get("key")?.trim() || "";

  if (!apiKey) {
    return wrappedTarget;
  }

  const canonical = new URL("https://iframely.net/api/iframe");

  canonical.searchParams.set("url", wrappedTarget);
  canonical.searchParams.set("key", apiKey);

  return canonical.href;
}

export function isEmbeddedVideoPlayerUrl(value: unknown): boolean {
  return normalizeEmbedPlayerUrl(value) !== null;
}

export function isDirectEmbedPlayerUrl(value: unknown): boolean {
  const normalized = normalizeEmbedPlayerUrl(value);

  if (!normalized) {
    return false;
  }

  const parsed = new URL(normalized);

  return (
    isBunnyPlayerUrl(normalized) ||
    (VIMEO_PLAYER_HOST.test(parsed.hostname) &&
      VIMEO_VIDEO_ID.test(parsed.pathname))
  );
}

/** Extracts the underlying Vimeo share URL from an Iframely wrapper URL. */
export function unwrapEmbedWrapperFallbackUrl(value: unknown): string | null {
  const parsed = safeHttpsUrl(value);

  return parsed ? unwrapIframelyTarget(parsed) : null;
}

const NESTED_PLAYER_PATTERNS: readonly RegExp[] = Object.freeze([
  /<iframe[^>]+src=["']([^"']+)["']/gi,
  /"(?:embed_url|config_url|player_url)"\s*:\s*"([^"]+)"/gi,
  /https:\/\/player\.vimeo\.com\/video\/\d+[^\s"'<>\\]*/gi,
]);

function resolveCandidateHref(candidate: string, baseUrl: string): string {
  try {
    return new URL(candidate.trim(), baseUrl).href;
  } catch {
    return "";
  }
}

/** Extracts a direct player iframe/config URL from wrapper or share-page HTML. */
export function extractNestedEmbedPlayerUrl(
  htmlText: string,
  baseUrl: string,
): string | null {
  const decoded = htmlText
    .replaceAll("&amp;", "&")
    .replace(/&#(?:x2f|47);/gi, "/")
    .replaceAll(String.raw`\/`, "/");

  for (const pattern of NESTED_PLAYER_PATTERNS) {
    for (const match of decoded.matchAll(pattern)) {
      const candidate = match[1] ?? match[0];
      const resolved = resolveCandidateHref(candidate, baseUrl);
      const normalized = resolved ? normalizeEmbedPlayerUrl(resolved) : null;

      if (normalized && isDirectEmbedPlayerUrl(normalized)) {
        return normalized;
      }
    }
  }

  return null;
}
