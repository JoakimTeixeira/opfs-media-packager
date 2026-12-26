import {
  embeddedMediaUrl,
  isObjectRecord,
  isSafeHttpsUrl,
  tryParseUrl,
} from "./link-extraction.ts";
import { extractMediaFromJson } from "./media-extraction.ts";
import { isBunnyPlayerUrl } from "../lib/media/embed-player-url.ts";
import { extractDocumentsFromPayload } from "./topic-payload.ts";
import type { DecodedEnvelopeResult, ProbedStream } from "./types.ts";

const videoPlayerHostPattern =
  /(?:^|\.)(?:vimeo\.com|loom\.com|mediadelivery\.net|wistia\.com|wistia\.net|cloudflarestream\.com|videodelivery\.net|mux\.com|jwplayer\.com|vidyard\.com|sproutvideo\.com|brightcove\.net|vzaar\.com)$|^(?:player|embed|stream|video)\./i;

const EMBEDDED_PLAYER_API_TYPE_CODE = 7;
const DIRECT_VIDEO_API_TYPE_CODE = 12;

function isKnownVideoType(value: Record<string, unknown>): boolean {
  return (
    value.tipo === EMBEDDED_PLAYER_API_TYPE_CODE ||
    value.tipo === DIRECT_VIDEO_API_TYPE_CODE
  );
}

function bunnyPlayerFields(rawUrl: string): { readonly embedUrl?: string } {
  return isBunnyPlayerUrl(rawUrl) ? { embedUrl: rawUrl } : {};
}

function looksLikeDirectVideoAddress(url: string): boolean {
  if (!isSafeHttpsUrl(url)) {
    return false;
  }

  const parsed = tryParseUrl(url);

  if (!parsed) {
    return false;
  }

  return (
    /\.m3u8?(?:$|[?#])/i.test(parsed.pathname) ||
    /\/hls(?:\/|$)/i.test(parsed.pathname) ||
    /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\/|$)/i.test(
      parsed.pathname,
    ) ||
    videoPlayerHostPattern.test(parsed.hostname)
  );
}

function decodedStreamFromValue(
  value: Record<string, unknown>,
  topicId: string | undefined,
  cachedStreamsById: Map<string, ProbedStream>,
): DecodedEnvelopeResult {
  const rawUrl = typeof value.url === "string" ? value.url : "";
  const extracted = extractMediaFromJson(value);
  const mediaUrl = embeddedMediaUrl(value) || extracted.mediaUrl;

  const url =
    isKnownVideoType(value) || looksLikeDirectVideoAddress(rawUrl)
      ? rawUrl
      : "";

  const documents = extractDocumentsFromPayload(
    value,
    typeof value.nome === "string" ? value.nome : "",
    globalThis.location?.href || "",
  );

  if (!url && !mediaUrl && !documents) {
    return Object.freeze({ validEnvelope: true, stream: null });
  }

  const stream: ProbedStream = Object.freeze({
    url,
    mediaUrl,
    ...bunnyPlayerFields(rawUrl),
    subtitles: extracted.subtitles,
    ...(documents ? { documents } : {}),
  });

  if (topicId) {
    cachedStreamsById.set(topicId, stream);
  }

  return Object.freeze({ validEnvelope: true, stream });
}

export function createApiTrackDecoder(
  cachedStreamsById: Map<string, ProbedStream>,
) {
  async function decodeApiTrackEnvelope(
    text: string,
    topicId?: string,
  ): Promise<DecodedEnvelopeResult> {
    try {
      const envelope: unknown = JSON.parse(text);

      const encoded =
        isObjectRecord(envelope) && typeof envelope.content === "string"
          ? envelope.content
          : "";

      if (!encoded || typeof DecompressionStream === "undefined") {
        return Object.freeze({ validEnvelope: false, stream: null });
      }

      const bytes = Uint8Array.from(
        atob(encoded),
        (character) => character.codePointAt(0) ?? 0,
      );

      const compressed = new Blob([bytes])
        .stream()
        .pipeThrough(new DecompressionStream("deflate"));

      const value: unknown = JSON.parse(await new Response(compressed).text());

      if (!isObjectRecord(value)) {
        return Object.freeze({ validEnvelope: false, stream: null });
      }

      return decodedStreamFromValue(value, topicId, cachedStreamsById);
    } catch {
      return Object.freeze({ validEnvelope: false, stream: null });
    }
  }

  return Object.freeze({ decodeApiTrackEnvelope });
}
