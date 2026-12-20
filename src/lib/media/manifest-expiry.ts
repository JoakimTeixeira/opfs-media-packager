const DEFAULT_EXPIRY_BUFFER_SECONDS = 60;
const MILLISECONDS_PER_SECOND = 1000;
const MIN_UNIX_SECONDS = 1_000_000_000;

const PATH_EXPIRY_PATTERN = /(?:^|\/|~)exp=(\d{9,12})(?:~|\/|$)/i;
const EXPIRY_QUERY_KEYS = ["exp", "expires", "Expires"] as const;
const UNIX_SECONDS_PATTERN = /^\d{9,12}$/;

function parseUnixSeconds(rawValue: string): number | null {
  if (!UNIX_SECONDS_PATTERN.test(rawValue)) {
    return null;
  }

  const seconds = Number(rawValue);

  if (seconds < MIN_UNIX_SECONDS) {
    return null;
  }

  return seconds * MILLISECONDS_PER_SECOND;
}

/**
 * Extracts a Unix expiry timestamp in milliseconds from signed CDN manifest
 * URLs (such as Akamai/Vimeo `/exp=...~acl=...` path tokens or `exp`/`expires`
 * query parameters).
 */
export function extractManifestExpiryMs(rawUrl: string): number | null {
  try {
    const parsed = new URL(rawUrl);
    const pathMatch = PATH_EXPIRY_PATTERN.exec(parsed.pathname);

    if (pathMatch) {
      return parseUnixSeconds(pathMatch[1]);
    }

    for (const key of EXPIRY_QUERY_KEYS) {
      const value = parsed.searchParams.get(key);

      if (value) {
        return parseUnixSeconds(value);
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Returns true when a manifest URL embeds an expiry timestamp that has passed
 * or falls within the safety buffer before the request starts.
 */
export function isManifestUrlExpiring(
  rawUrl: string,
  nowMs = Date.now(),
  bufferSeconds = DEFAULT_EXPIRY_BUFFER_SECONDS,
): boolean {
  const expiryMs = extractManifestExpiryMs(rawUrl);

  if (expiryMs === null) {
    return false;
  }

  return expiryMs <= nowMs + bufferSeconds * MILLISECONDS_PER_SECOND;
}
