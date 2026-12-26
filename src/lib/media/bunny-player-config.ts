import { safeMediaUrl } from "../security/security.ts";
import type { RawSubtitleTrack } from "./hls-master.ts";

function playerAttribute(element: string, name: string): string {
  const attributes = element.matchAll(
    /\s([a-z][\w:-]*)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,
  );

  for (const attribute of attributes) {
    if (attribute[1].toLowerCase() === name) {
      return attribute[2].replace(/^["']|["']$/g, "").replaceAll("&amp;", "&");
    }
  }

  return "";
}

function playerResourceUrl(raw: string, baseUrl: string): string {
  try {
    return raw ? safeMediaUrl(new URL(raw, baseUrl).href) || "" : "";
  } catch {
    return "";
  }
}

/** Reads the stream and caption elements supplied by a Bunny video player. */
export function parseBunnyPlayerConfig(
  html: string,
  baseUrl: string,
): {
  readonly hlsUrl: string;
  readonly progressiveOptions: readonly [];
  readonly subtitles: readonly RawSubtitleTrack[];
  readonly title: string;
} | null {
  const player = /<bunny-stream-video\b[^>]*>/i.exec(html)?.[0];

  const hlsUrl = playerResourceUrl(
    player ? playerAttribute(player, "content-src") : "",
    baseUrl,
  );

  if (!hlsUrl || !/\.m3u8(?:$|[?#])/i.test(hlsUrl)) {
    return null;
  }

  const subtitles: RawSubtitleTrack[] = [];
  const seen = new Set<string>();

  for (const match of html.matchAll(/<track\b[^>]*>/gi)) {
    const element = match[0];
    const kind = playerAttribute(element, "kind").toLowerCase();

    if (kind !== "captions" && kind !== "subtitles") {
      continue;
    }

    const url = playerResourceUrl(playerAttribute(element, "src"), baseUrl);

    if (!url || seen.has(url)) {
      continue;
    }

    seen.add(url);
    const language = playerAttribute(element, "srclang");
    const label = playerAttribute(element, "label") || language || "Subtitle";

    subtitles.push(Object.freeze({ url, language, label }));
  }

  return Object.freeze({
    hlsUrl,
    progressiveOptions: Object.freeze([]) as readonly [],
    subtitles: Object.freeze(subtitles),
    title: "",
  });
}
