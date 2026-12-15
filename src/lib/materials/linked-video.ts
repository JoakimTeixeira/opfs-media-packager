const EXCLUDED_EXTERNAL_VIDEO_HOST_PATTERN =
  /(?:^|\.)(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;

const LINKED_VIDEO_HOST_PATTERN =
  /(?:^|\.)(?:vimeo\.com|loom\.com|mediadelivery\.net|wistia\.com|wistia\.net|cloudflarestream\.com|videodelivery\.net|mux\.com|jwplayer\.com|vidyard\.com|sproutvideo\.com|brightcove\.net|vzaar\.com)$|^(?:player|embed|stream|video)\./i;

const LINKED_STATIC_ASSET_PATTERN =
  /\.(?:png|jpe?g|gif|webp|svg|ico|bmp|avif|css|js|mjs|woff2?|ttf|eot|otf|pdf|zip|rar|7z|tar|gz|json|xml|txt|md|csv|docx?|xlsx?|pptx?)(?:[?#]|$)/i;

const LINKED_NON_VIDEO_PATH_PATTERN =
  /(?:^|\/)(?:settings|profile|account|members|notifications|messages|chat|checkout|billing|pricing|sign[_-]?in|sign[_-]?up|login|logout|auth|session|certificate|certificado|leaderboard|dashboard|referrals|indicacoes|thumbnail|thumbnails|avatar|avatars)(?:\/|$|\?)/i;

const COURSE_LESSON_PATH_SCORE = 30;
const COURSE_PAGE_PATH_SCORE = 25;
const VIDEO_HOST_SCORE = 35;

function registrableDomain(host: string): string {
  const parts = host.toLowerCase().split(".");

  if (parts.length < 2) {
    return "";
  }

  const take =
    parts.at(-1)?.length === 2 && (parts.at(-2)?.length || 0) <= 3 ? 3 : 2;

  return parts.slice(-take).join(".");
}

/** Checks whether two hostnames share the same registrable site domain. */
export function isSameSiteHost(hostA: string, hostB: string): boolean {
  const rootA = registrableDomain(hostA);

  return Boolean(rootA) && rootA === registrableDomain(hostB);
}

function parseHttpsUrl(value: string, base?: string): URL | null {
  try {
    const parsed = base ? new URL(value, base) : new URL(value);

    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

const TRACK_SECTION_PATH_PATTERN = /^\/c\/([^/]+)\/sections(?:\/|$)/i;

const SPACE_ROOT_PATH_PATTERN = /^\/c\/([^/]+)\/?$/i;

const SPACE_PATH_PATTERN = /^\/c\/([^/]+)/i;

const SLUG_TRACK_PATH_PATTERN = /^\/courses\/([^/]+)/i;

function currentTrackSlug(pathname: string): string {
  const match =
    SPACE_PATH_PATTERN.exec(pathname) ?? SLUG_TRACK_PATH_PATTERN.exec(pathname);

  return match ? match[1].toLowerCase() : "";
}

function linkedTrackSlug(pathname: string): string {
  const match =
    TRACK_SECTION_PATH_PATTERN.exec(pathname) ??
    SPACE_ROOT_PATH_PATTERN.exec(pathname) ??
    SLUG_TRACK_PATH_PATTERN.exec(pathname);

  return match ? match[1].toLowerCase() : "";
}

function parseSameOriginHttpsPair(
  rawUrl: string,
  currentPageUrl: string,
): { readonly candidate: URL; readonly current: URL } | null {
  const candidate = parseHttpsUrl(rawUrl, currentPageUrl);
  const current = parseHttpsUrl(currentPageUrl);

  if (!candidate || !current || candidate.origin !== current.origin) {
    return null;
  }

  return { candidate, current };
}

/**
 * Checks whether a same-origin URL points to a topic, section, or track home
 * belonging to a different track than the current page. Such links are
 * membership promotions or cross-track references, never supplementary
 * material of the current topic.
 */
export function isOtherTrackUrl(
  rawUrl: string,
  currentPageUrl: string,
): boolean {
  const pair = parseSameOriginHttpsPair(rawUrl, currentPageUrl);

  if (!pair) {
    return false;
  }

  const candidateSlug = linkedTrackSlug(pair.candidate.pathname);

  return (
    Boolean(candidateSlug) &&
    candidateSlug !== currentTrackSlug(pair.current.pathname)
  );
}

function scoreSameSiteLinkedPath(pathname: string): number {
  if (/^\/c\/[^/]+\/sections\/[^/]+\/lessons\/[^/]+/i.test(pathname)) {
    return COURSE_LESSON_PATH_SCORE;
  }

  if (/^\/c\/[^/]+\/(?!sections\/?$)[^/]+/i.test(pathname)) {
    return COURSE_PAGE_PATH_SCORE;
  }

  if (
    /^\/(?:courses|posts|videos|watch|aulas|meetups|lives)\//i.test(pathname)
  ) {
    return 18;
  }

  return 0;
}

/**
 * Scores a candidate URL linked from a topic body to rank likely video posts
 * or embedded players while rejecting static assets and account pages.
 */
export function scoreLinkedVideoUrl(
  rawHref: string,
  currentPageUrl: string,
): number {
  const parsed = parseHttpsUrl(rawHref, currentPageUrl);
  const current = parseHttpsUrl(currentPageUrl);

  if (!parsed || !current) {
    return 0;
  }

  if (
    `${parsed.origin}${parsed.pathname}${parsed.search}` ===
    `${current.origin}${current.pathname}${current.search}`
  ) {
    return 0;
  }

  if (
    EXCLUDED_EXTERNAL_VIDEO_HOST_PATTERN.test(parsed.hostname) ||
    LINKED_STATIC_ASSET_PATTERN.test(parsed.pathname) ||
    LINKED_NON_VIDEO_PATH_PATTERN.test(parsed.pathname)
  ) {
    return 0;
  }

  if (isOtherTrackUrl(parsed.href, current.href)) {
    return 0;
  }

  if (LINKED_VIDEO_HOST_PATTERN.test(parsed.hostname)) {
    return VIDEO_HOST_SCORE;
  }

  if (/(?:^|\/)(?:embed|player)(?:\/|$)/i.test(parsed.pathname)) {
    return 32;
  }

  if (!isSameSiteHost(parsed.hostname, current.hostname)) {
    return 0;
  }

  return scoreSameSiteLinkedPath(parsed.pathname);
}

const SIDEBAR_TRACK_TOPIC_PATTERN =
  /^\/c\/([^/]+)\/sections\/[^/]+\/lessons\/[^/]+/i;

const SLUG_TRACK_TOPIC_PATTERN = /^\/courses\/([^/]+)/i;

function isSameTrackSiblingUrl(
  candidatePathname: string,
  currentPathname: string,
): boolean {
  const currentSidebar = SIDEBAR_TRACK_TOPIC_PATTERN.exec(currentPathname);

  const candidateSidebar = SIDEBAR_TRACK_TOPIC_PATTERN.exec(candidatePathname);

  if (currentSidebar && candidateSidebar) {
    return (
      currentSidebar[1].toLowerCase() === candidateSidebar[1].toLowerCase()
    );
  }

  const currentTrack = SLUG_TRACK_TOPIC_PATTERN.exec(currentPathname);
  const candidateTrack = SLUG_TRACK_TOPIC_PATTERN.exec(candidatePathname);

  if (currentTrack && candidateTrack) {
    return currentTrack[1].toLowerCase() === candidateTrack[1].toLowerCase();
  }

  return false;
}

/**
 * Checks whether a URL inside a video topic's rich-text body points to a
 * supplementary same-origin post or event page rather than a sibling topic
 * in the same track.
 */
export function isSupplementaryLinkedPostUrl(
  rawUrl: string,
  currentPageUrl: string,
): boolean {
  const pair = parseSameOriginHttpsPair(rawUrl, currentPageUrl);

  if (!pair) {
    return false;
  }

  if (scoreLinkedVideoUrl(pair.candidate.href, pair.current.href) <= 0) {
    return false;
  }

  return !isSameTrackSiblingUrl(pair.candidate.pathname, pair.current.pathname);
}
