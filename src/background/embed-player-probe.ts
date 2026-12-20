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

function directEmbedCandidateFromDocument(
  documentData: {
    readonly finalUrl: string;
    readonly htmlText: string;
  },
  isDirectUrl: typeof isDirectEmbedPlayerUrl,
  extractNestedUrl: typeof extractNestedEmbedPlayerUrl,
): string | null {
  if (isDirectUrl(documentData.finalUrl)) {
    return documentData.finalUrl;
  }

  return extractNestedUrl(documentData.htmlText, documentData.finalUrl);
}

async function fetchEmbedPlayerDocument(
  targetUrl: string,
  sourceUrl: string,
  ruleId: number,
  toMutableSessionRule: EmbedPlayerProbeDependencies["toMutableSessionRule"],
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

async function buildHlsEmbedStream(options: {
  readonly config: NonNullable<ReturnType<typeof parseEmbedPlayerConfig>>;
  readonly sourceUrl: string;
  readonly extraSubtitleUrls: readonly SubtitleCandidate[];
  readonly ruleId: number;
  readonly title: string;
  readonly sourceTabId: number | null;
  readonly buildProbedStream: EmbedPlayerProbeDependencies["buildProbedStream"];
}): Promise<ProbedStream | null> {
  const { config, sourceUrl, extraSubtitleUrls, ruleId, title, sourceTabId } =
    options;

  if (!config.hlsUrl) {
    return null;
  }

  const stream = await options.buildProbedStream(
    config.hlsUrl,
    sourceUrl,
    extraSubtitleUrls,
    ruleId,
    title,
    sourceTabId,
  );

  if (!stream || !title) {
    return stream;
  }

  return Object.freeze({ ...stream, title });
}

async function buildProgressiveEmbedStream(options: {
  readonly config: NonNullable<ReturnType<typeof parseEmbedPlayerConfig>>;
  readonly sourceUrl: string;
  readonly extraSubtitleUrls: readonly SubtitleCandidate[];
  readonly title: string;
  readonly sourceTabId: number | null;
  readonly resolveExtraSubtitleList: EmbedPlayerProbeDependencies["resolveExtraSubtitleList"];
}): Promise<ProbedStream | null> {
  const { config, sourceUrl, extraSubtitleUrls, title, sourceTabId } = options;

  const subtitles = await options.resolveExtraSubtitleList(
    extraSubtitleUrls,
    sourceUrl,
    title,
    sourceTabId,
  );

  const bestUrl = config.progressiveOptions[0].url;

  return Object.freeze({
    key: streamIdentity(bestUrl) || bestUrl,
    url: bestUrl,
    host: new URL(bestUrl).host,
    title: title || "Track stream",
    sourceUrl,
    kind: "direct" as const,
    qualityOptions: config.progressiveOptions,
    subtitles: uniqueSubtitles(subtitles),
    detectedAt: Date.now(),
  });
}

export function createEmbedPlayerProbe({
  authorizationRuleId,
  toMutableSessionRule,
  buildProbedStream,
  resolveExtraSubtitleList,
}: EmbedPlayerProbeDependencies) {
  const fetchDocument = (
    targetUrl: string,
    sourceUrl: string,
    ruleId: number,
  ) =>
    fetchEmbedPlayerDocument(
      targetUrl,
      sourceUrl,
      ruleId,
      toMutableSessionRule,
    );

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

    const fallbackDoc = await fetchDocument(fallbackUrl, sourceUrl, ruleId);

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
      directUrl: directEmbedCandidateFromDocument(
        fallbackDoc,
        isDirectEmbedPlayerUrl,
        extractNestedEmbedPlayerUrl,
      ),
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
    const initialDoc = await fetchDocument(embedUrl, sourceUrl, ruleId);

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
      ? directEmbedCandidateFromDocument(
          initialDoc,
          isDirectEmbedPlayerUrl,
          extractNestedEmbedPlayerUrl,
        )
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

    return fetchDirectEmbedPayload(
      initialDirect || fallbackOutcome?.directUrl || "",
      initialDoc?.finalUrl || "",
      fallbackOutcome?.resolvedUrl || "",
      sourceUrl,
      ruleId,
    );
  }

  async function fetchDirectEmbedPayload(
    directCandidate: string,
    initialFinalUrl: string,
    fallbackResolvedUrl: string,
    sourceUrl: string,
    ruleId: number,
  ): Promise<{
    readonly config: NonNullable<ReturnType<typeof parseEmbedPlayerConfig>>;
    readonly resolvedUrl: string;
  } | null> {
    if (!directCandidate) {
      return null;
    }

    if (initialFinalUrl === directCandidate) {
      return null;
    }

    if (directCandidate === fallbackResolvedUrl) {
      return null;
    }

    const directDoc = await fetchDocument(directCandidate, sourceUrl, ruleId);

    if (!directDoc) {
      return null;
    }

    const parsed = parseEmbedPlayerConfig(
      directDoc.htmlText,
      directDoc.finalUrl,
    );

    if (!parsed) {
      return null;
    }

    return { config: parsed, resolvedUrl: directDoc.finalUrl };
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

    const config = resolved.config;

    const combinedSubtitles: SubtitleCandidate[] = [
      ...config.subtitles,
      ...extraSubtitleUrls,
    ];

    const resolvedTitle = config.title || fallbackText;

    const hlsStream = await buildHlsEmbedStream({
      config,
      sourceUrl,
      extraSubtitleUrls: combinedSubtitles,
      ruleId,
      title: resolvedTitle,
      sourceTabId,
      buildProbedStream,
    });

    const resolvedEmbedUrl = resolved.resolvedUrl || embedUrl;

    if (hlsStream) {
      return Object.freeze({ ...hlsStream, embedUrl: resolvedEmbedUrl });
    }

    if (!config.progressiveOptions.length) {
      return null;
    }

    const progressiveStream = await buildProgressiveEmbedStream({
      config,
      sourceUrl,
      extraSubtitleUrls: combinedSubtitles,
      title: resolvedTitle,
      sourceTabId,
      resolveExtraSubtitleList,
    });

    return progressiveStream
      ? Object.freeze({ ...progressiveStream, embedUrl: resolvedEmbedUrl })
      : null;
  }

  return Object.freeze({ resolveEmbedPlayerStream });
}
