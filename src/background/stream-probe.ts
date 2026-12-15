import type {
  HlsMasterMetadata,
  VideoQualityOption,
} from "../lib/media/hls-master.ts";
import { directQualityOption } from "../background-media.ts";
import { masterUrlForDetectedManifest } from "../lib/media/player-adapters.ts";
import {
  isDirectVideoUrl,
  streamIdentity,
} from "../lib/media/stream-identity.ts";
import { safeMediaUrl, validTabId } from "../lib/security/security.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import type {
  ProbedStream,
  SubtitleCandidate,
  SubtitleTrack,
} from "./types.ts";

interface StreamProbeDependencies {
  readonly authorizationRuleId: number;
  readonly authorizeMediaUrl: (
    mediaUrl: string,
    sourcePageUrl: string,
    ruleId: number,
  ) => Promise<void>;
  readonly inspectManifest: (
    manifestUrl: string,
    sourceUrl: string,
    sourceTabId?: number | null,
  ) => Promise<HlsMasterMetadata>;
  readonly findAvailableQualityOptions: (
    manifestUrl: string,
    sourceUrl: string,
  ) => Promise<VideoQualityOption[]>;
  readonly uniqueQualityOptions: (
    options: readonly VideoQualityOption[],
  ) => VideoQualityOption[];
  readonly resolveExtraSubtitleList: (
    candidates: readonly SubtitleCandidate[],
    sourceUrl: string,
    fallbackText: string,
    sourceTabId: number | null,
  ) => Promise<SubtitleTrack[]>;
  readonly uniqueSubtitles: (
    tracks: readonly SubtitleTrack[],
  ) => SubtitleTrack[];
}

export function createStreamProbeService({
  authorizationRuleId,
  authorizeMediaUrl,
  inspectManifest,
  findAvailableQualityOptions,
  uniqueQualityOptions,
  resolveExtraSubtitleList,
  uniqueSubtitles,
}: StreamProbeDependencies) {
  function isPresent<T>(value: T | null | undefined): value is T {
    return value !== null && value !== undefined;
  }

  async function inspectAuthorizedManifest(
    candidateUrl: string,
    sourceUrl: string,
    ruleId = authorizationRuleId,
    sourceTabId: number | null = null,
  ): Promise<{
    readonly manifestUrl: string;
    readonly metadata: HlsMasterMetadata;
  }> {
    const masterUrl = masterUrlForDetectedManifest(candidateUrl);

    const targets =
      masterUrl && masterUrl !== candidateUrl
        ? [masterUrl, candidateUrl]
        : [candidateUrl];

    for (const targetUrl of targets) {
      await authorizeMediaUrl(targetUrl, sourceUrl, ruleId).catch(() => {});

      try {
        const metadata = await inspectManifest(targetUrl, sourceUrl);

        if (metadata.isMaster || targetUrl === candidateUrl) {
          return Object.freeze({ manifestUrl: targetUrl, metadata });
        }
      } catch {
        // Try the detected manifest before returning an empty result.
      }
    }

    if (validTabId(sourceTabId) && isTrackPage(sourceUrl)) {
      try {
        const metadata = await inspectManifest(
          candidateUrl,
          sourceUrl,
          sourceTabId,
        );

        return Object.freeze({ manifestUrl: candidateUrl, metadata });
      } catch {
        // The signed-in page may also be unable to read this manifest.
      }
    }

    return Object.freeze({
      manifestUrl: candidateUrl,
      metadata: Object.freeze({
        isMaster: false,
        qualityOptions: Object.freeze([]),
        subtitles: Object.freeze([]),
      }),
    });
  }

  async function buildProbedStream(
    rawUrl: string,
    sourceUrl: string,
    extraSubtitleUrls: readonly SubtitleCandidate[] = [],
    ruleId = authorizationRuleId,
    fallbackText = "",
    sourceTabId: number | null = null,
  ): Promise<ProbedStream | null> {
    const safeBase = safeMediaUrl(rawUrl);

    if (!safeBase) {
      return null;
    }

    if (isDirectVideoUrl(safeBase)) {
      const directVideoSubtitles = await resolveExtraSubtitleList(
        extraSubtitleUrls,
        sourceUrl,
        fallbackText,
        sourceTabId,
      );

      return Object.freeze({
        key: streamIdentity(safeBase) || safeBase,
        url: safeBase,
        host: new URL(safeBase).host,
        title: "Track stream",
        sourceUrl,
        kind: "direct" as const,
        qualityOptions: Object.freeze([
          Object.freeze({ url: safeBase, label: "Original MP4" }),
        ]),
        subtitles: uniqueSubtitles(directVideoSubtitles),
        detectedAt: Date.now(),
      });
    }

    const base = safeBase.replace(/\/$/, "");

    const candidateUrl = /\.m3u8?(?:$|[?#])/i.test(base)
      ? base
      : `${base}/playlist.m3u8`;

    const { manifestUrl, metadata } = await inspectAuthorizedManifest(
      candidateUrl,
      sourceUrl,
      ruleId,
      sourceTabId,
    );

    const detectedQualityOption = metadata.isMaster
      ? null
      : directQualityOption(candidateUrl);

    const playerQualityOptions =
      metadata.isMaster && metadata.qualityOptions.length
        ? []
        : await findAvailableQualityOptions(manifestUrl, sourceUrl);

    const qualityOptions = uniqueQualityOptions(
      [
        ...metadata.qualityOptions,
        detectedQualityOption,
        ...playerQualityOptions,
      ].filter(isPresent),
    );

    const extraSubtitles = await resolveExtraSubtitleList(
      extraSubtitleUrls,
      sourceUrl,
      fallbackText,
      sourceTabId,
    );

    return Object.freeze({
      key: streamIdentity(manifestUrl) || manifestUrl,
      url: manifestUrl,
      host: new URL(manifestUrl).host,
      title: "Track stream",
      sourceUrl,
      kind: metadata.isMaster ? ("master" as const) : ("media" as const),
      qualityOptions,
      subtitles: uniqueSubtitles([...metadata.subtitles, ...extraSubtitles]),
      detectedAt: Date.now(),
    });
  }

  return Object.freeze({ buildProbedStream, inspectAuthorizedManifest });
}
