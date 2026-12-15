import { uniqueSubtitles } from "./subtitle-resolver.ts";
import {
  isDirectEmbedPlayerUrl,
  extractNestedEmbedPlayerUrl,
  normalizeEmbedPlayerUrl,
  parseEmbedPlayerConfig,
  unwrapEmbedWrapperFallbackUrl,
  embedPlayerAuthorizationRule,
  type EmbedAuthorizationRule,
} from "../lib/media/embed-player.ts";
import { streamIdentity } from "../lib/media/stream-identity.ts";
import type {
  ProbedStream,
  SubtitleCandidate,
  SubtitleTrack,
} from "./types.ts";

interface EmbedPlayerProbeDependencies {
  readonly authorizationRuleId: number;
  readonly toMutableSessionRule: (
    rule: EmbedAuthorizationRule,
    ruleId: number,
  ) => chrome.declarativeNetRequest.Rule;
  readonly buildProbedStream: (
    rawUrl: string,
    sourceUrl: string,
    extraSubtitleUrls?: readonly SubtitleCandidate[],
    ruleId?: number,
    fallbackText?: string,
    sourceTabId?: number | null,
  ) => Promise<ProbedStream | null>;
  readonly resolveExtraSubtitleList: (
    candidates: readonly SubtitleCandidate[],
    sourceUrl: string,
    fallbackText: string,
    sourceTabId: number | null,
  ) => Promise<SubtitleTrack[]>;
}

export function createEmbedPlayerProbe({
  authorizationRuleId,
  toMutableSessionRule,
  buildProbedStream,
  resolveExtraSubtitleList,
}: EmbedPlayerProbeDependencies) {
  async function fetchEmbedPlayerDocument(
    targetUrl: string,
    sourceUrl: string,
    ruleId: number,
  ): Promise<{ readonly finalUrl: string; readonly htmlText: string } | null> {
    const rule = embedPlayerAuthorizationRule(
      targetUrl,
      sourceUrl,
      chrome.runtime.id,
      ruleId,
    );

    if (rule) {
      await chrome.declarativeNetRequest
        .updateSessionRules({
          removeRuleIds: [ruleId],
          addRules: [toMutableSessionRule(rule, ruleId)],
        })
        .catch(() => {});
    }

    try {
      const response = await fetch(targetUrl, {
        cache: "no-store",
        credentials: "omit",
        redirect: "follow",
      }).catch(() => null);

      if (!response?.ok) {
        return null;
      }

      const finalUrl = normalizeEmbedPlayerUrl(response.url) || targetUrl;

      return { finalUrl, htmlText: await response.text() };
    } finally {
      if (rule) {
        await chrome.declarativeNetRequest
          .updateSessionRules({ removeRuleIds: [ruleId] })
          .catch(() => {});
      }
    }
  }

  function directEmbedCandidateFromDocument(documentData: {
    readonly finalUrl: string;
    readonly htmlText: string;
  }): string | null {
    if (isDirectEmbedPlayerUrl(documentData.finalUrl)) {
      return documentData.finalUrl;
    }

    return extractNestedEmbedPlayerUrl(
      documentData.htmlText,
      documentData.finalUrl,
    );
  }

  async function resolveEmbedFallbackPayload(
    embedUrl: string,
    sourceUrl: string,
    ruleId: number,
  ): Promise<{
    readonly directUrl: string | null;
    readonly parsedConfig: ReturnType<typeof parseEmbedPlayerConfig>;
    readonly resolvedUrl: string;
  }> {
    const fallbackUrl = unwrapEmbedWrapperFallbackUrl(embedUrl);

    if (!fallbackUrl || fallbackUrl === embedUrl) {
      return { directUrl: null, parsedConfig: null, resolvedUrl: "" };
    }

    const fallbackDoc = await fetchEmbedPlayerDocument(
      fallbackUrl,
      sourceUrl,
      ruleId,
    );

    if (!fallbackDoc) {
      return { directUrl: null, parsedConfig: null, resolvedUrl: "" };
    }

    const parsedConfig = parseEmbedPlayerConfig(
      fallbackDoc.htmlText,
      fallbackDoc.finalUrl,
    );

    if (parsedConfig) {
      return {
        directUrl: fallbackDoc.finalUrl,
        parsedConfig,
        resolvedUrl: fallbackDoc.finalUrl,
      };
    }

    return {
      directUrl: directEmbedCandidateFromDocument(fallbackDoc),
      parsedConfig: null,
      resolvedUrl: fallbackDoc.finalUrl,
    };
  }

  async function resolveEmbedPlayerPayload(
    embedUrl: string,
    sourceUrl: string,
    ruleId: number,
  ): Promise<{
    readonly config: NonNullable<ReturnType<typeof parseEmbedPlayerConfig>>;
    readonly resolvedUrl: string;
  } | null> {
    const initialDoc = await fetchEmbedPlayerDocument(
      embedUrl,
      sourceUrl,
      ruleId,
    );

    if (initialDoc) {
      const initialParsed = parseEmbedPlayerConfig(
        initialDoc.htmlText,
        initialDoc.finalUrl,
      );

      if (initialParsed) {
        return { config: initialParsed, resolvedUrl: initialDoc.finalUrl };
      }
    }

    const initialDirect = initialDoc
      ? directEmbedCandidateFromDocument(initialDoc)
      : null;

    const fallbackOutcome = initialDirect
      ? null
      : await resolveEmbedFallbackPayload(embedUrl, sourceUrl, ruleId);

    if (fallbackOutcome?.parsedConfig) {
      return {
        config: fallbackOutcome.parsedConfig,
        resolvedUrl: fallbackOutcome.resolvedUrl,
      };
    }

    const directCandidate = initialDirect || fallbackOutcome?.directUrl || "";

    if (!directCandidate) {
      return null;
    }

    if (initialDoc?.finalUrl === directCandidate) {
      return null;
    }

    if (directCandidate === fallbackOutcome?.resolvedUrl) {
      return null;
    }

    const directDoc = await fetchEmbedPlayerDocument(
      directCandidate,
      sourceUrl,
      ruleId,
    );

    if (!directDoc) {
      return null;
    }

    const parsed = parseEmbedPlayerConfig(
      directDoc.htmlText,
      directDoc.finalUrl,
    );

    return parsed ? { config: parsed, resolvedUrl: directDoc.finalUrl } : null;
  }

  async function resolveEmbedPlayerStream(
    rawEmbedUrl: string,
    sourceUrl: string,
    extraSubtitleUrls: readonly SubtitleCandidate[] = [],
    ruleId = authorizationRuleId,
    fallbackText = "",
    sourceTabId: number | null = null,
  ): Promise<ProbedStream | null> {
    const embedUrl = normalizeEmbedPlayerUrl(rawEmbedUrl);

    if (!embedUrl) {
      return null;
    }

    const resolved = await resolveEmbedPlayerPayload(
      embedUrl,
      sourceUrl,
      ruleId,
    );

    if (!resolved) {
      return null;
    }

    const parsed = resolved.config;

    const combinedSubtitles: SubtitleCandidate[] = [
      ...parsed.subtitles,
      ...extraSubtitleUrls,
    ];

    const resolvedTitle = parsed.title || fallbackText;

    if (parsed.hlsUrl) {
      const hlsStream = await buildProbedStream(
        parsed.hlsUrl,
        sourceUrl,
        combinedSubtitles,
        ruleId,
        resolvedTitle,
        sourceTabId,
      );

      if (hlsStream) {
        return resolvedTitle
          ? Object.freeze({ ...hlsStream, title: resolvedTitle })
          : hlsStream;
      }
    }

    if (!parsed.progressiveOptions.length) {
      return null;
    }

    const subtitles = await resolveExtraSubtitleList(
      combinedSubtitles,
      sourceUrl,
      resolvedTitle,
      sourceTabId,
    );

    const bestUrl = parsed.progressiveOptions[0].url;

    return Object.freeze({
      key: streamIdentity(bestUrl) || bestUrl,
      url: bestUrl,
      host: new URL(bestUrl).host,
      title: resolvedTitle || "Track stream",
      sourceUrl,
      kind: "direct" as const,
      qualityOptions: parsed.progressiveOptions,
      subtitles: uniqueSubtitles(subtitles),
      detectedAt: Date.now(),
    });
  }

  return Object.freeze({ resolveEmbedPlayerStream });
}
