import { externalRecord } from "./external-values.ts";
import { boundedText, safeMediaUrl } from "./security.ts";
import type { ValidatedSubtitleTrack } from "./extension-messages.ts";

const MAX_SUBTITLE_TRACK_CANDIDATES = 20;
const MAX_SUBTITLE_LANGUAGE_LENGTH = 80;
const MAX_SUBTITLE_LABEL_LENGTH = 160;

export function knownSubtitleTracksFromPage(
  candidates: unknown,
): readonly ValidatedSubtitleTrack[] {
  if (!Array.isArray(candidates)) {
    return Object.freeze([]);
  }

  return Object.freeze(
    candidates
      .slice(0, MAX_SUBTITLE_TRACK_CANDIDATES)
      .flatMap((candidate): ValidatedSubtitleTrack[] => {
        const record = externalRecord(candidate);

        if (!record) {
          return [];
        }

        const url = safeMediaUrl(record.url);

        const language = boundedText(
          record.language,
          MAX_SUBTITLE_LANGUAGE_LENGTH,
        ).trim();

        if (!url || !language) {
          return [];
        }

        return [
          Object.freeze({
            url,
            language,
            label: boundedText(record.label, MAX_SUBTITLE_LABEL_LENGTH),
          }),
        ];
      }),
  );
}
