import { clampConcurrency } from "../lib/downloads/segments.ts";
import { boundedText } from "../lib/security/security.ts";
import type {
  ExternalRecord,
  ExternalValue,
} from "../lib/security/external-values.ts";
import { outputFormatOrDefault } from "../lib/downloads/download-preferences.ts";

function updatedTrackQualityPreference(
  rawValue: ExternalValue,
  fallback: ExternalValue,
): string | undefined {
  const existing = typeof fallback === "string" ? fallback : undefined;

  if (typeof rawValue !== "string") {
    return existing;
  }

  const trimmed = rawValue.trim();

  if (
    trimmed === "best" ||
    trimmed === "smallest" ||
    /^\d{3,4}$/.test(trimmed)
  ) {
    return trimmed;
  }

  return existing;
}

export function mergeTrackDownloadPreferences(
  current: ExternalRecord,
  message: ExternalRecord,
): ExternalRecord {
  const outputFormat =
    typeof message.outputFormat === "string"
      ? outputFormatOrDefault(message.outputFormat)
      : current.outputFormat;

  const numericConcurrency = Number(message.segmentConcurrency);

  const segmentConcurrency = Number.isFinite(numericConcurrency)
    ? clampConcurrency(numericConcurrency)
    : current.segmentConcurrency;

  const trackQualityPreference = updatedTrackQualityPreference(
    message.trackQualityPreference,
    current.trackQualityPreference,
  );

  const preferredQualityLabel =
    typeof message.preferredQualityLabel === "string"
      ? boundedText(message.preferredQualityLabel, 100)
      : current.preferredQualityLabel;

  return {
    ...current,
    outputFormat,
    segmentConcurrency,
    ...(trackQualityPreference ? { trackQualityPreference } : {}),
    ...(typeof preferredQualityLabel === "string"
      ? { preferredQualityLabel }
      : {}),
  };
}
