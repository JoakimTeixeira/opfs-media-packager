import { isApiTrackPage, isTrackPage } from "../track/track-adapters.ts";
import {
  outputFormatOrDefault,
  segmentConcurrencyOrDefault,
  trackDownloadModeOrDefault,
  type OutputFormat,
  type TrackDownloadMode,
} from "../downloads/download-preferences.ts";
import { externalRecord, type ExternalRecord } from "./external-values.ts";
import type { VideoQualityOption } from "../media/hls-master.ts";
import { boundedText, safeMediaUrl, validTabId } from "./security.ts";

const MAX_QUALITY_OPTION_LABEL_LENGTH = 80;
const MAX_QUALITY_OPTIONS = 10;
const MAX_SUBTITLE_LANGUAGE_LENGTH = 80;
const MAX_SUBTITLE_LABEL_LENGTH = 160;
const MAX_DOWNLOAD_TITLE_LENGTH = 240;
const MAX_SELECTED_QUALITY_LABEL_LENGTH = 100;

export interface ValidatedSubtitleTrack {
  readonly url: string;
  readonly language: string;
  readonly label: string;
}

export interface ValidatedDownloadRequest {
  readonly url: string;
  readonly selectedQualityUrl: string;
  readonly title: string;
  readonly sourceUrl: string;
  readonly sourceTabId: number | null;
  readonly selectedLabel: string;
  readonly qualityOptions: readonly VideoQualityOption[];
  readonly downloadMode: TrackDownloadMode;
  readonly segmentConcurrency: number;
  readonly outputFormat: OutputFormat;
  readonly autoStart: boolean;
  readonly subtitle: ValidatedSubtitleTrack | null;
}

function objectRecord(value: unknown): ExternalRecord | null {
  return externalRecord(value);
}

/**
 * Keeps only page-supplied video quality choices that have a safe manifest
 * address. A choice pairs a visible height such as 720p with its HLS manifest.
 */
function availableQualityOptions(
  candidates: unknown,
): readonly VideoQualityOption[] {
  if (!Array.isArray(candidates)) {
    return Object.freeze([]);
  }

  return Object.freeze(
    candidates
      .slice(0, MAX_QUALITY_OPTIONS)
      .flatMap((candidate): VideoQualityOption[] => {
        const record = objectRecord(candidate);

        if (!record) {
          return [];
        }

        const url = safeMediaUrl(record.url);

        const label = boundedText(
          record.label,
          MAX_QUALITY_OPTION_LABEL_LENGTH,
        ).trim();

        const audioUri = safeMediaUrl(record.audioUri);

        if (!url || !/^\d{3,4}p(?:\s|\(|$)/i.test(label)) {
          return [];
        }

        return [
          Object.freeze({
            url,
            label,
            ...(audioUri ? { audioUri } : {}),
          }),
        ];
      }),
  );
}

export function isTrustedExtensionSender(
  sender: unknown,
  extensionId: string,
  extensionOrigin: string,
): boolean {
  const record = objectRecord(sender);

  if (!record) {
    return false;
  }

  return (
    record.id === extensionId &&
    typeof record.url === "string" &&
    record.url.startsWith(extensionOrigin)
  );
}

export function isTrustedApiTrackSender(
  sender: unknown,
  extensionId: string,
): boolean {
  const record = objectRecord(sender);

  if (!record) {
    return false;
  }

  return (
    record.id === extensionId &&
    record.frameId === 0 &&
    isApiTrackPage(record.url)
  );
}

export function isTrustedTrackSender(
  sender: unknown,
  extensionId: string,
): boolean {
  const record = objectRecord(sender);

  if (!record) {
    return false;
  }

  if (record.id !== extensionId || record.frameId !== 0) {
    return false;
  }

  return isTrackPage(record.url);
}

/**
 * Accepts trusted track-page frames, including hidden same-origin probe
 * iframes created during headless track scanning.
 */
export function isTrustedTrackFrameSender(
  sender: unknown,
  extensionId: string,
): boolean {
  const record = objectRecord(sender);

  if (!record) {
    return false;
  }

  if (record.id !== extensionId || !validTabId(record.frameId)) {
    return false;
  }

  return isTrackPage(record.url);
}

function validatedRequestSubtitle(
  rawSubtitle: unknown,
): ValidatedSubtitleTrack | null | undefined {
  if (!rawSubtitle) {
    return null;
  }

  const subtitle = objectRecord(rawSubtitle);
  const subtitleUrl = subtitle ? safeMediaUrl(subtitle.url) : null;

  if (!subtitle || !subtitleUrl) {
    return undefined;
  }

  return Object.freeze({
    url: subtitleUrl,
    language: boundedText(subtitle.language, MAX_SUBTITLE_LANGUAGE_LENGTH),
    label: boundedText(subtitle.label, MAX_SUBTITLE_LABEL_LENGTH),
  });
}

function validatedSourceTabId(rawTabId: unknown): number | null {
  return validTabId(rawTabId) ? rawTabId : null;
}

/**
 * Validates the short-lived download request passed from the popup to the
 * extension page that owns the download workflow. The request contains data
 * from a web page, so every field is checked before use.
 */
export function validatedDownloadRequest(
  candidate: unknown,
): ValidatedDownloadRequest | null {
  const record = objectRecord(candidate);

  if (!record) {
    return null;
  }

  const downloadMode = trackDownloadModeOrDefault(record.downloadMode);
  const url = safeMediaUrl(record.url) || "";

  // The last two properties are read only from saved requests created by
  // earlier releases. New requests always send selectedQualityUrl.
  const selectedQualityUrl =
    safeMediaUrl(
      record.selectedQualityUrl ||
        record.selectedRendition ||
        record.selectedVariant,
    ) || "";

  if (downloadMode !== "documents" && (!url || !selectedQualityUrl)) {
    return null;
  }

  const subtitle = validatedRequestSubtitle(record.subtitle);

  if (subtitle === undefined) {
    return null;
  }

  return Object.freeze({
    url,
    selectedQualityUrl,
    title: boundedText(record.title, MAX_DOWNLOAD_TITLE_LENGTH),
    sourceUrl: safeMediaUrl(record.sourceUrl) || "",
    sourceTabId: validatedSourceTabId(record.sourceTabId),
    selectedLabel: boundedText(
      record.selectedLabel,
      MAX_SELECTED_QUALITY_LABEL_LENGTH,
    ),
    // renditions was the former name for the list of video quality choices.
    qualityOptions: availableQualityOptions(
      record.qualityOptions || record.renditions,
    ),
    downloadMode,
    segmentConcurrency: segmentConcurrencyOrDefault(record.segmentConcurrency),
    outputFormat: outputFormatOrDefault(record.outputFormat),
    autoStart: record.autoStart === true,
    subtitle,
  });
}
