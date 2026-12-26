import {
  languageInName,
  languageInUrl,
  languageLabel,
} from "../background-media.ts";
import { boundedText, safeMediaUrl } from "../lib/security/security.ts";
import { uniqueBy } from "../lib/shared/unique-by.ts";
import {
  isStoryboardSubtitleUrl,
  isTranscriptMetadataUrl,
} from "../lib/subtitles/subtitle-tracks.ts";

import type { SubtitleCandidate, SubtitleTrack } from "./types.ts";

const MAX_SUBTITLE_LABEL_LENGTH = 160;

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

function candidateSubtitleRawUrl(candidate: SubtitleCandidate): unknown {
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

function candidateSubtitleLanguage(candidate: SubtitleCandidate): string {
  if (
    typeof candidate !== "object" ||
    typeof candidate?.language !== "string"
  ) {
    return "";
  }

  return (
    languageLabel(candidate.language) || languageInName(candidate.language)
  );
}

function candidateSubtitleLabel(candidate: SubtitleCandidate): string {
  if (typeof candidate !== "object" || typeof candidate?.label !== "string") {
    return "";
  }

  return boundedText(candidate.label, MAX_SUBTITLE_LABEL_LENGTH);
}

function knownSubtitleLanguage(
  candidateLanguage: string,
  candidateLabel: string,
  safeUrl: string,
): string {
  return (
    candidateLanguage ||
    languageInName(candidateLabel) ||
    languageInUrl(safeUrl)
  );
}

export function uniqueSubtitles(
  tracks: readonly SubtitleTrack[],
): SubtitleTrack[] {
  return uniqueBy(
    tracks.filter((track) => Boolean(track?.url)),
    (track) => track.url,
  );
}

export function createSubtitleResolver(inspectSubtitle: SubtitleInspector) {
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

    const candidateLang = candidateSubtitleLanguage(candidate);
    const candidateLabel = candidateSubtitleLabel(candidate);

    const knownLanguage = knownSubtitleLanguage(
      candidateLang,
      candidateLabel,
      safeSubUrl,
    );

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
