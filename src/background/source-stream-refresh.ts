import { extractFeaturedMediaEmbed } from "../lib/materials/topic-assets.ts";
import { extractNestedEmbedPlayerUrl } from "../lib/media/embed-player.ts";
import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import type { UsableTrackTopic } from "../lib/track/track-plan.ts";
import {
  createTopicStreamRescanner,
  resolveLiveSourceTab,
  type TopicRescanDependencies,
  type TopicRescanRequest,
} from "./topic-stream-rescan.ts";
import type { ProbedStream, SubtitleCandidate } from "./types.ts";

const SIDEBAR_TOPIC_ROUTE =
  /^\/c\/([^/]+)\/sections\/([^/]+)\/lessons\/([^/]+)/i;

const TOPIC_ID_CAPTURE_INDEX = 3;

const SPACE_ID_PATTERNS = [
  /\/internal_api\/courses\/(\d+)\//i,
  /"space_id"\s*:\s*(\d+)/i,
  /"course_id"\s*:\s*(\d+)/i,
];

export interface SourceStreamRefreshRequest {
  readonly embedUrl: string;
  readonly sourceUrl: string;
  readonly title: string;
  readonly sourceTabId: number | null;
  readonly trackUrl?: string;
  readonly trackTopic?: UsableTrackTopic;
  readonly isPrimary?: boolean;
  readonly forceRescan?: boolean;
}

interface SourceStreamRefreshDependencies {
  readonly resolveEmbedPlayerStream: (
    rawEmbedUrl: string,
    sourceUrl: string,
    extraSubtitleUrls?: readonly SubtitleCandidate[],
    ruleId?: number,
    fallbackText?: string,
    sourceTabId?: number | null,
  ) => Promise<ProbedStream | null>;
  readonly buildProbedStream: (
    rawUrl: string,
    sourceUrl: string,
    extraSubtitleUrls?: readonly SubtitleCandidate[],
    ruleId?: number,
    fallbackText?: string,
    sourceTabId?: number | null,
  ) => Promise<ProbedStream | null>;
  readonly mediaAuthorizationRuleId: number;
  readonly rescanTopicStream?: (
    request: TopicRescanRequest,
  ) => Promise<ProbedStream | null>;
  readonly rescan?: Omit<TopicRescanDependencies, "resolveSourceTab">;
  readonly fetchImpl?: typeof fetch;
}

function extractSpaceIdFromHtml(html: string): string {
  for (const pattern of SPACE_ID_PATTERNS) {
    const match = pattern.exec(html);

    if (match?.[1]) {
      return match[1];
    }
  }

  return "";
}

function extractDirectHlsUrl(payload: unknown): string {
  const record = externalRecord(payload);
  const featured = externalRecord(record?.featured_media);
  const variants = externalRecord(record?.video_variants);

  const candidates = [record?.playback_url, variants?.hls, featured?.url];

  for (const candidate of candidates) {
    const safeUrl = safeMediaUrl(candidate);

    if (safeUrl && /\.m3u8(?:$|\?)/i.test(safeUrl)) {
      return safeUrl;
    }
  }

  return "";
}

async function fetchSourceTopicPayload(
  sourceUrl: string,
  html: string,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  const route = SIDEBAR_TOPIC_ROUTE.exec(new URL(sourceUrl).pathname);
  const spaceId = extractSpaceIdFromHtml(html);

  if (!route || !spaceId) {
    return null;
  }

  const apiUrl = new URL(
    `/internal_api/courses/${encodeURIComponent(spaceId)}/sections/${encodeURIComponent(route[2])}/lessons/${encodeURIComponent(route[TOPIC_ID_CAPTURE_INDEX])}`,
    sourceUrl,
  ).href;

  const response = await fetchImpl(apiUrl, {
    cache: "no-store",
    credentials: "include",
  }).catch(() => null);

  if (!response?.ok) {
    return null;
  }

  return response.json().catch(() => null);
}

export function createSourceStreamRefresher({
  resolveEmbedPlayerStream,
  buildProbedStream,
  mediaAuthorizationRuleId,
  rescanTopicStream,
  rescan,
  fetchImpl = fetch,
}: SourceStreamRefreshDependencies) {
  const activeRescanner =
    rescanTopicStream ??
    (rescan
      ? createTopicStreamRescanner({
          ...rescan,
          resolveSourceTab: resolveLiveSourceTab,
        }).rescanTopicStream
      : undefined);

  async function resolveFromPayload(
    payload: unknown,
    request: SourceStreamRefreshRequest,
  ): Promise<ProbedStream | null> {
    const embedded = extractFeaturedMediaEmbed(payload, request.sourceUrl);

    if (embedded?.url) {
      const stream = await resolveEmbedPlayerStream(
        embedded.url,
        request.sourceUrl,
        [],
        mediaAuthorizationRuleId,
        request.title,
        request.sourceTabId,
      );

      if (stream) {
        return stream;
      }
    }

    const hlsUrl = extractDirectHlsUrl(payload);

    if (!hlsUrl) {
      return null;
    }

    return buildProbedStream(
      hlsUrl,
      request.sourceUrl,
      [],
      mediaAuthorizationRuleId,
      request.title,
      request.sourceTabId,
    );
  }

  async function refreshFromSourcePage(
    request: SourceStreamRefreshRequest,
  ): Promise<ProbedStream | null> {
    const safeSourceUrl = safeMediaUrl(request.sourceUrl);

    if (!safeSourceUrl) {
      return null;
    }

    const response = await fetchImpl(safeSourceUrl, {
      cache: "no-store",
      credentials: "include",
    }).catch(() => null);

    if (!response?.ok) {
      return null;
    }

    const html = await response.text().catch(() => "");
    const nestedEmbed = extractNestedEmbedPlayerUrl(html, safeSourceUrl);

    if (nestedEmbed) {
      const embedStream = await resolveEmbedPlayerStream(
        nestedEmbed,
        safeSourceUrl,
        [],
        mediaAuthorizationRuleId,
        request.title,
        request.sourceTabId,
      );

      if (embedStream) {
        return embedStream;
      }
    }

    const payload = await fetchSourceTopicPayload(
      safeSourceUrl,
      html,
      fetchImpl,
    );

    if (!payload) {
      return null;
    }

    return resolveFromPayload(payload, {
      ...request,
      sourceUrl: safeSourceUrl,
    });
  }

  async function rescanFromTrack(
    request: SourceStreamRefreshRequest,
  ): Promise<ProbedStream | null> {
    if (!activeRescanner || !request.trackTopic) {
      return null;
    }

    return activeRescanner({
      trackTopic: request.trackTopic,
      trackUrl: request.trackUrl ?? "",
      sourceTabId: request.sourceTabId,
      sourceUrl: request.sourceUrl,
      embedUrl: request.embedUrl,
      isPrimary: request.isPrimary !== false,
    });
  }

  async function refreshStreamFromSource(
    request: SourceStreamRefreshRequest,
  ): Promise<ProbedStream | null> {
    if (request.forceRescan) {
      return rescanFromTrack(request);
    }

    if (request.embedUrl) {
      const direct = await resolveEmbedPlayerStream(
        request.embedUrl,
        request.sourceUrl,
        [],
        mediaAuthorizationRuleId,
        request.title,
        request.sourceTabId,
      );

      if (direct) {
        return direct;
      }
    }

    const fromPage = await refreshFromSourcePage(request);

    if (fromPage) {
      return fromPage;
    }

    return rescanFromTrack(request);
  }

  return Object.freeze({ refreshStreamFromSource });
}
