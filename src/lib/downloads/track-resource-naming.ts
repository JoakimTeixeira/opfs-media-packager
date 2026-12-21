import {
  assignExtraMaterialOrdinals,
  extraMaterialLabel,
  formatTopicAssetStem,
} from "../materials/extra-material.ts";
import {
  prefixedDocumentFilename,
  topicNumberPrefix,
} from "../materials/topic-asset-filenames.ts";

interface NamedSourceEntry {
  readonly sourceUrl?: string;
}

interface TopicResourceSourcesInput {
  readonly extraVideos?: readonly NamedSourceEntry[];
  readonly documents?: {
    readonly extraNotes?: readonly NamedSourceEntry[];
    readonly pdfs?: readonly NamedSourceEntry[];
    readonly images?: readonly NamedSourceEntry[];
    readonly files?: readonly NamedSourceEntry[];
    readonly diagrams?: readonly NamedSourceEntry[];
    readonly slides?: readonly NamedSourceEntry[];
  };
}

export interface TopicResourceOrdinals {
  readonly videos: readonly number[];
  readonly notes: readonly number[];
  readonly bySource: ReadonlyMap<string, number>;
}

const TRAILING_EXTENSION_PATTERN = /\.([a-z0-9]{2,6})$/i;

export function buildTopicResourceOrdinals(
  topic: TopicResourceSourcesInput,
): TopicResourceOrdinals {
  const documents = topic.documents;

  const assetSources = documents
    ? [
        ...(documents.pdfs ?? []).map((asset) => asset.sourceUrl),
        ...(documents.files ?? []).map((asset) => asset.sourceUrl),
        ...(documents.images ?? []).map((asset) => asset.sourceUrl),
        ...(documents.diagrams ?? []).map((asset) => asset.sourceUrl),
        ...(documents.slides ?? []).map((asset) => asset.sourceUrl),
      ]
    : [];

  return assignExtraMaterialOrdinals(
    (topic.extraVideos ?? []).map((video) => video.sourceUrl),
    (documents?.extraNotes ?? []).map((note) => note.sourceUrl),
    assetSources,
  );
}

export function formatExtraVideoResourceTitle(
  topicTitle: string,
  ordinal: number,
  rawTitle: string,
): string {
  return extraMaterialLabel(topicTitle, ordinal, rawTitle);
}

export function formatExtraNoteResourceTitle(
  topicTitle: string,
  ordinal: number,
  rawTitle: string,
): string {
  return extraMaterialLabel(topicTitle, ordinal, rawTitle);
}

function inferredExtension(rawName: string, defaultExtension?: string): string {
  if (defaultExtension) {
    return defaultExtension.trim().replace(/^\.+/, "").toLowerCase();
  }

  const match = TRAILING_EXTENSION_PATTERN.exec(rawName.trim());

  return match ? match[1].toLowerCase() : "";
}

export function formatDocumentResourceTitle(options: {
  readonly topicTitle: string;
  readonly rawName: string;
  readonly fallbackStem: string;
  readonly defaultExtension?: string;
  readonly sourceUrl?: string;
  readonly ordinalBySource: ReadonlyMap<string, number>;
}): string {
  const formatted = formatTopicAssetStem({
    topicTitle: options.topicTitle,
    rawName: options.rawName || options.fallbackStem,
    sourceUrl: options.sourceUrl,
    ordinalBySource: options.ordinalBySource,
  });

  const extension = inferredExtension(
    options.rawName,
    options.defaultExtension,
  );

  if (extension) {
    return prefixedDocumentFilename(
      formatted.prefixTitle,
      formatted.rawName,
      extension,
      options.fallbackStem,
    );
  }

  const prefix = topicNumberPrefix(formatted.prefixTitle);
  const stem = formatted.rawName.trim() || options.fallbackStem;

  if (!prefix || stem.startsWith(prefix)) {
    return stem;
  }

  return `${prefix}${stem}`;
}
