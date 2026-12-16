import { isApiTrackPage } from "../track/track-adapters.ts";
import type { VideoQualityOption } from "./hls-master.ts";

const QUALITY_HEIGHT_1080 = 1080;
const QUALITY_HEIGHT_720 = 720;
const QUALITY_HEIGHT_480 = 480;
const QUALITY_HEIGHT_360 = 360;
const QUALITY_HEIGHT_240 = 240;

const supportedQualityHeights = [
  QUALITY_HEIGHT_1080,
  QUALITY_HEIGHT_720,
  QUALITY_HEIGHT_480,
  QUALITY_HEIGHT_360,
  QUALITY_HEIGHT_240,
] as const;

function isNumericQualityManifest(url: string): boolean {
  try {
    return /\/(?:\d{3,4}p\/[^/]+|master)\.m3u8?$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function numericQualityMasterUrl(url: string): string {
  const parsed = new URL(url);

  parsed.pathname = parsed.pathname.replace(
    /\/(?:\d{3,4}p\/[^/]+|master)\.m3u8?$/i,
    "/playlist.m3u8",
  );

  return parsed.href;
}

export function masterUrlForDetectedManifest(url: string): string | null {
  return isNumericQualityManifest(url) ? numericQualityMasterUrl(url) : null;
}

/**
 * Some track players authorize an adjacent quality manifest only when the
 * complete topic URL is sent as the referrer. Other media uses Chrome's
 * restrictive cross-origin referrer policy.
 */
export function mediaReferrerPolicy(
  mediaUrl: string,
  sourceUrl: string,
): "unsafe-url" | "strict-origin-when-cross-origin" {
  try {
    const media = new URL(mediaUrl);
    const source = new URL(sourceUrl);

    if (isNumericQualityManifest(media.href) && isApiTrackPage(source.href)) {
      return "unsafe-url";
    }
  } catch {
    // The normal restrictive policy also covers malformed page URLs.
  }

  return "strict-origin-when-cross-origin";
}

/**
 * Lists numeric quality manifest addresses. The caller checks each address
 * and keeps the qualities available to the signed-in browser session.
 */
export function numericQualityOptions(
  url: string,
): readonly VideoQualityOption[] {
  try {
    const parsed = new URL(url);

    const match = /^(.*)\/(?:\d{3,4}p\/[^/]+|master|playlist)\.m3u8$/i.exec(
      parsed.pathname,
    );

    if (!match) {
      return Object.freeze([]);
    }

    return Object.freeze(
      supportedQualityHeights.map((height) => {
        const candidate = new URL(parsed.href);

        candidate.pathname = `${match[1]}/${height}p/video.m3u8`;

        return Object.freeze({ url: candidate.href, label: `${height}p` });
      }),
    );
  } catch {
    return Object.freeze([]);
  }
}
