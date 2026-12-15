import {
  languageInName,
  languageInUrl,
  languageLabel,
} from "../background-media.ts";
import { boundedText, safeMediaUrl } from "../lib/security/security.ts";
import {
  isStoryboardSubtitleUrl,
  isTranscriptMetadataUrl,
} from "../lib/subtitles/subtitle-tracks.ts";
import type { ExternalValue } from "../lib/security/external-values.ts";
import type { SubtitleCandidate, SubtitleTrack } from "./types.ts";

interface SubtitleInspection {
  readonly language: string;
  readonly resolvedUrl?: string;
}

type SubtitleInspector = (
  url: string,
  fallbackText: string,
  sourceUrl: string,
  sourceTabId: number | null,
) => Promise<SubtitleInspection | null>;

export function uniqueSubtitles(
  tracks: readonly SubtitleTrack[],
): SubtitleTrack[] {
  return tracks.filter(
    (track, index, all) =>
      Boolean(track?.url) &&
      all.findIndex((other) => other.url === track.url) === index,
  );
}

export function createSubtitleResolver(inspectSubtitle: SubtitleInspector) {
  function candidateSubtitleRawUrl(
    candidate: SubtitleCandidate,
  ): ExternalValue {
    if (typeof candidate === "string") {
      return candidate;
    }

    return (
      candidate?.url ??
      candidate?.webvtt_file_url ??
      candidate?.transcript_url ??
      candidate?.transcript
    );
  }

  async function resolveExtraSubtitle(
    candidate: SubtitleCandidate,
    sourceUrl: string,
    fallbackText = "",
    sourceTabId: number | null = null,
  ): Promise<SubtitleTrack | null> {
    const safeSubUrl = safeMediaUrl(candidateSubtitleRawUrl(candidate));

    if (!safeSubUrl || isStoryboardSubtitleUrl(safeSubUrl)) {
      return null;
    }

    const candidateLang =
      typeof candidate === "object" && typeof candidate?.language === "string"
        ? languageLabel(candidate.language) ||
          languageInName(candidate.language)
        : "";

    const candidateLabel =
      typeof candidate === "object" && typeof candidate?.label === "string"
        ? boundedText(candidate.label, 160)
        : "";

    const knownLanguage =
      candidateLang ||
      languageInName(candidateLabel) ||
      languageInUrl(safeSubUrl);

    const inspected =
      knownLanguage && !isTranscriptMetadataUrl(safeSubUrl)
        ? { language: knownLanguage }
        : await inspectSubtitle(
            safeSubUrl,
            fallbackText,
            sourceUrl,
            sourceTabId,
          );

    if (!inspected) {
      return null;
    }

    const resolvedUrl = inspected.resolvedUrl || safeSubUrl;

    return Object.freeze({
      url: resolvedUrl,
      label:
        candidateLabel ||
        new URL(resolvedUrl).pathname.split("/").pop() ||
        "Subtitle",
      language: knownLanguage || inspected.language || "Subtitle",
    });
  }

  async function resolveExtraSubtitleList(
    extraSubtitleUrls: readonly SubtitleCandidate[],
    sourceUrl: string,
    fallbackText: string,
    sourceTabId: number | null,
  ): Promise<SubtitleTrack[]> {
    if (!extraSubtitleUrls.length) {
      return [];
    }

    const resolved = await Promise.all(
      extraSubtitleUrls.map((candidate) =>
        resolveExtraSubtitle(candidate, sourceUrl, fallbackText, sourceTabId),
      ),
    );

    return resolved.filter((track): track is SubtitleTrack => track !== null);
  }

  return Object.freeze({ resolveExtraSubtitle, resolveExtraSubtitleList });
}
