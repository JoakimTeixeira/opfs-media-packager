import { topicNumberPrefix } from "./topic-asset-filenames.ts";

const LEADING_OUTLINE_NUMBER_PATTERN = /^\d+(?:\.\d+)*\.?\s+/;

/**
 * Normalizes a supplementary post URL to its lowercase origin and pathname so
 * companion assets and videos from the same linked post share one ordinal.
 */
export function normalizeExtraSourceKey(sourceUrl: string | undefined): string {
  const trimmed = sourceUrl?.trim() ?? "";

  if (!trimmed) {
    return "";
  }

  try {
    const parsed = new URL(trimmed);

    return `${parsed.origin}${parsed.pathname}`.toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

/**
 * Builds the display name of supplementary material found through a link in a
 * topic, for example `1.2.1 Material Extra - Sample Review`.
 */
export function extraMaterialLabel(
  topicTitle: string,
  ordinal: number,
  rawTitle: string,
): string {
  const outline = topicNumberPrefix(topicTitle).trim().replace(/\.$/, "");
  const title = rawTitle.trim().replace(LEADING_OUTLINE_NUMBER_PATTERN, "");
  const lead = outline ? `${outline}.${ordinal} ` : "";
  const counter = outline ? "" : ` ${ordinal}`;

  return title
    ? `${lead}Material Extra${counter} - ${title}`
    : `${lead}Material Extra${counter}`;
}

/**
 * Assigns stable `1`-based ordinals in first-seen source URL order so all
 * supplementary files, diagrams, videos, and notes from one linked post share
 * the same `<topic>.<ordinal> Material Extra` prefix.
 */
export function buildExtraMaterialOrdinalMap(
  sources: readonly (string | undefined)[],
): ReadonlyMap<string, number> {
  const ordinalBySource = new Map<string, number>();

  for (const source of sources) {
    const key = normalizeExtraSourceKey(source);

    if (!key || ordinalBySource.has(key)) {
      continue;
    }

    ordinalBySource.set(key, ordinalBySource.size + 1);
  }

  return ordinalBySource;
}

/**
 * Assigns one stable ordinal per distinct linked post so that a linked post's
 * video, Markdown note, and merged companion assets share one `<topic>.<ordinal>`
 * prefix.
 */
export function assignExtraMaterialOrdinals(
  videoSources: readonly (string | undefined)[],
  noteSources: readonly (string | undefined)[],
  assetSources: readonly (string | undefined)[] = [],
): {
  readonly videos: readonly number[];
  readonly notes: readonly number[];
  readonly bySource: ReadonlyMap<string, number>;
} {
  const ordinalBySource = new Map(
    buildExtraMaterialOrdinalMap([
      ...videoSources,
      ...noteSources,
      ...assetSources,
    ]),
  );

  const counter = { last: ordinalBySource.size };

  const ordinalFor = (sourceUrl: string | undefined): number => {
    const key = normalizeExtraSourceKey(sourceUrl);
    const known = key ? ordinalBySource.get(key) : undefined;

    if (known !== undefined) {
      return known;
    }

    counter.last += 1;

    return counter.last;
  };

  return Object.freeze({
    videos: videoSources.map(ordinalFor),
    notes: noteSources.map(ordinalFor),
    bySource: ordinalBySource,
  });
}

/**
 * Formats an asset stem using `<topic>.<ordinal> Material Extra - <Title>` when
 * the asset originated from a supplementary linked post, otherwise preserving
 * standard primary-topic naming.
 */
export function formatTopicAssetStem(options: {
  readonly topicTitle: string;
  readonly rawName: string;
  readonly sourceUrl?: string;
  readonly ordinalBySource?: ReadonlyMap<string, number>;
}): { readonly prefixTitle: string; readonly rawName: string } {
  const key = normalizeExtraSourceKey(options.sourceUrl);
  const ordinal = key ? options.ordinalBySource?.get(key) : undefined;

  if (ordinal === undefined) {
    return { prefixTitle: options.topicTitle, rawName: options.rawName };
  }

  return {
    prefixTitle: "",
    rawName: extraMaterialLabel(options.topicTitle, ordinal, options.rawName),
  };
}
