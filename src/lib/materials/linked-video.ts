const EXCLUDED_EXTERNAL_VIDEO_HOSTS = new Set([
  "youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
]);

const LINKED_VIDEO_HOSTS = new Set([
  "vimeo.com",
  "loom.com",
  "mediadelivery.net",
  "wistia.com",
  "wistia.net",
  "cloudflarestream.com",
  "videodelivery.net",
  "mux.com",
  "jwplayer.com",
  "vidyard.com",
  "sproutvideo.com",
  "brightcove.net",
  "vzaar.com",
]);

const LINKED_STATIC_ASSET_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "ico",
  "bmp",
  "avif",
  "css",
  "js",
  "mjs",
  "woff",
  "woff2",
  "ttf",
  "eot",
  "otf",
  "pdf",
  "zip",
  "rar",
  "7z",
  "tar",
  "gz",
  "json",
  "xml",
  "txt",
  "md",
  "csv",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
]);

const LINKED_NON_VIDEO_PATHS = new Set([
  "settings",
  "profile",
  "account",
  "members",
  "notifications",
  "messages",
  "chat",
  "checkout",
  "billing",
  "pricing",
  "sign_in",
  "sign-in",
  "signin",
  "sign_up",
  "sign-up",
  "signup",
  "login",
  "logout",
  "auth",
  "session",
  "certificate",
  "certificado",
  "leaderboard",
  "dashboard",
  "referrals",
  "indicacoes",
  "thumbnail",
  "thumbnails",
  "avatar",
  "avatars",
]);

function isHostOrSubdomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function isExcludedExternalVideoHost(host: string): boolean {
  const normalizedHost = host.toLowerCase();

  return [...EXCLUDED_EXTERNAL_VIDEO_HOSTS].some((domain) =>
    isHostOrSubdomain(normalizedHost, domain),
  );
}

function isLinkedVideoHost(host: string): boolean {
  const normalizedHost = host.toLowerCase();

  return (
    [...LINKED_VIDEO_HOSTS].some((domain) =>
      isHostOrSubdomain(normalizedHost, domain),
    ) || /^(?:player|embed|stream|video)\./i.test(host)
  );
}

function isLinkedStaticAsset(pathname: string): boolean {
  const filename = pathname.split("/").at(-1) || "";
  const extensionStart = filename.lastIndexOf(".");

  return (
    extensionStart >= 0 &&
    LINKED_STATIC_ASSET_EXTENSIONS.has(
      filename.slice(extensionStart + 1).toLowerCase(),
    )
  );
}

function isLinkedNonVideoPath(pathname: string): boolean {
  return pathname
    .split("/")
    .some((segment) => LINKED_NON_VIDEO_PATHS.has(segment.toLowerCase()));
}

const COURSE_LESSON_PATH_SCORE = 30;
const COURSE_PAGE_PATH_SCORE = 25;
const VIDEO_HOST_SCORE = 35;
const LAST_DOMAIN_LABEL_INDEX = -1;
const PENULTIMATE_DOMAIN_LABEL_INDEX = -2;
const TWO_LABEL_DOMAIN_SUFFIX_LENGTH = 2;
const THREE_LABEL_DOMAIN_SUFFIX_LENGTH = 3;
const SAME_SITE_DISCOVERY_PATH_SCORE = 18;

function registrableDomain(host: string): string {
  const parts = host.toLowerCase().split(".");

  if (parts.length < 2) {
    return "";
  }

  const take =
    parts.at(LAST_DOMAIN_LABEL_INDEX)?.length ===
      TWO_LABEL_DOMAIN_SUFFIX_LENGTH &&
    (parts.at(PENULTIMATE_DOMAIN_LABEL_INDEX)?.length || 0) <=
      THREE_LABEL_DOMAIN_SUFFIX_LENGTH
      ? THREE_LABEL_DOMAIN_SUFFIX_LENGTH
      : TWO_LABEL_DOMAIN_SUFFIX_LENGTH;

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
    return SAME_SITE_DISCOVERY_PATH_SCORE;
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
    isExcludedExternalVideoHost(parsed.hostname) ||
    isLinkedStaticAsset(parsed.pathname) ||
    isLinkedNonVideoPath(parsed.pathname)
  ) {
    return 0;
  }

  if (isOtherTrackUrl(parsed.href, current.href)) {
    return 0;
  }

  if (isLinkedVideoHost(parsed.hostname)) {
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
