import { canonicalDocumentUrlKey } from "./topic-asset-urls.ts";
import {
  countTopicCompanionDocuments,
  emptyTopicCompanionDocuments,
} from "./topic-asset-availability.ts";
import type {
  TopicCompanionDocuments,
  TopicMarkdownNote,
  TopicFileAsset,
  TopicLinkAsset,
} from "./topic-assets.ts";

function mergeUniqueAssets<T extends { readonly url: string }>(
  primaryList: readonly T[],
  secondaryList: readonly T[],
  kind: TopicFileAsset["kind"] | TopicLinkAsset["kind"],
): readonly T[] {
  const seen = new Set<string>();
  const merged: T[] = [];

  for (const item of [...primaryList, ...secondaryList]) {
    const key = canonicalDocumentUrlKey(item.url, kind);

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    merged.push(item);
  }

  return Object.freeze(merged);
}

function mergeUniqueNotes(
  firstNotes: readonly TopicMarkdownNote[],
  secondNotes: readonly TopicMarkdownNote[],
): readonly TopicMarkdownNote[] {
  const seen = new Set<string>();
  const merged: TopicMarkdownNote[] = [];

  for (const note of [...firstNotes, ...secondNotes]) {
    if (!note.markdown.trim()) {
      continue;
    }

    const key = note.sourceUrl
      ? `url:${canonicalDocumentUrlKey(note.sourceUrl, "note")}`
      : `text:${note.title.trim()}|${note.markdown.trim()}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    merged.push(Object.freeze(note));
  }

  return Object.freeze(merged);
}

function buildSecondaryExtraNotes(
  secondary: TopicCompanionDocuments,
  noteMeta?: { readonly title: string; readonly sourceUrl?: string },
): readonly TopicMarkdownNote[] {
  const existing = secondary.extraNotes ?? [];

  if (!noteMeta || !secondary.markdown.trim()) {
    return existing;
  }

  return [
    ...existing,
    Object.freeze({
      title: noteMeta.title.trim() || "Linked note",
      markdown: secondary.markdown,
      ...(noteMeta.sourceUrl ? { sourceUrl: noteMeta.sourceUrl } : {}),
    }),
  ];
}

function tagAssetsWithSource<T extends { readonly sourceUrl?: string }>(
  assets: readonly T[],
  sourceUrl: string | undefined,
): readonly T[] {
  if (!sourceUrl || !assets.length) {
    return assets;
  }

  return Object.freeze(
    assets.map((asset) =>
      asset.sourceUrl ? asset : Object.freeze({ ...asset, sourceUrl }),
    ),
  );
}

function combineDocumentCollections(
  base: TopicCompanionDocuments,
  secondary: TopicCompanionDocuments,
  markdown: string,
  extraNotes: readonly TopicMarkdownNote[],
  secondarySourceUrl?: string,
): TopicCompanionDocuments | undefined {
  const files = mergeUniqueAssets(
    base.files ?? [],
    tagAssetsWithSource(secondary.files ?? [], secondarySourceUrl),
    "document",
  );

  const merged: TopicCompanionDocuments = Object.freeze({
    markdown,
    images: mergeUniqueAssets(
      base.images,
      tagAssetsWithSource(secondary.images, secondarySourceUrl),
      "image",
    ),
    pdfs: mergeUniqueAssets(
      base.pdfs,
      tagAssetsWithSource(secondary.pdfs, secondarySourceUrl),
      "pdf",
    ),
    ...(files.length ? { files } : {}),
    diagrams: mergeUniqueAssets(
      base.diagrams,
      tagAssetsWithSource(secondary.diagrams, secondarySourceUrl),
      "diagram",
    ),
    slides: mergeUniqueAssets(
      base.slides,
      tagAssetsWithSource(secondary.slides, secondarySourceUrl),
      "slides",
    ),
    ...(extraNotes.length ? { extraNotes } : {}),
  });

  return countTopicCompanionDocuments(merged) > 0 ? merged : undefined;
}

function isSingleLinkOrUrlLine(line: string): boolean {
  const withoutListMarker = line.trim().replace(/^(?:[-*+]|\d+\.)\s+/, "");

  if (/^https?:\/\/\S+$/i.test(withoutListMarker)) {
    return true;
  }

  if (!withoutListMarker.startsWith("[") || !withoutListMarker.endsWith(")")) {
    return false;
  }

  const separatorIndex = withoutListMarker.indexOf("](http");

  if (separatorIndex <= 1) {
    return false;
  }

  const href = withoutListMarker.slice(separatorIndex + 2, -1);

  return /^https?:\/\/\S+$/i.test(href);
}

/**
 * Returns true when a Topic's Markdown only contains heading(s) and a single
 * bare link/URL entry (such as a Track stub pointing to the primary video post).
 */
export function isLinkOnlyMarkdownStub(markdown: string): boolean {
  const contentLines = markdown
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => Boolean(line) && !/^#{1,6}\s+/.test(line));

  return contentLines.length === 1 && isSingleLinkOrUrlLine(contentLines[0]);
}

function hasOwnCompanionAssets(documents: TopicCompanionDocuments): boolean {
  return [
    documents.images,
    documents.pdfs,
    documents.files,
    documents.diagrams,
    documents.slides,
    documents.extraNotes,
  ].some((group) => Boolean(group?.length));
}

export function isSingleLinkStubDocuments(
  documents: TopicCompanionDocuments | null | undefined,
): boolean {
  return Boolean(
    documents &&
    !hasOwnCompanionAssets(documents) &&
    isLinkOnlyMarkdownStub(documents.markdown),
  );
}

function selectMergedMarkdown(
  baseMarkdown: string,
  secondaryMarkdown: string,
  preferSecondary: boolean,
  hasNoteMeta: boolean,
): string {
  if (preferSecondary) {
    return secondaryMarkdown.trim() ? secondaryMarkdown : baseMarkdown;
  }

  return hasNoteMeta ? baseMarkdown : baseMarkdown || secondaryMarkdown;
}

/**
 * Merges two sets of TopicCompanionDocuments, deduplicating files/links by canonical
 * URL and optionally preserving the secondary page's Markdown as a distinct
 * linked-post note (`extraNotes`) or promoting it over a link-only stub.
 */
export function mergeTopicCompanionDocuments(
  primary: TopicCompanionDocuments | null | undefined,
  secondary: TopicCompanionDocuments | null | undefined,
  options?: {
    readonly secondaryAsExtraNote?: {
      readonly title: string;
      readonly sourceUrl?: string;
    };
    readonly preferSecondaryMarkdown?: boolean;
  },
): TopicCompanionDocuments | undefined {
  if (!primary && !secondary) {
    return undefined;
  }

  if (!secondary) {
    return primary && countTopicCompanionDocuments(primary) > 0
      ? primary
      : undefined;
  }

  const base = primary ?? emptyTopicCompanionDocuments();
  const preferSecondary = Boolean(options?.preferSecondaryMarkdown);
  const noteMeta = preferSecondary ? undefined : options?.secondaryAsExtraNote;

  const markdown = selectMergedMarkdown(
    base.markdown,
    secondary.markdown,
    preferSecondary,
    Boolean(noteMeta),
  );

  const extraNotes = mergeUniqueNotes(
    base.extraNotes ?? [],
    buildSecondaryExtraNotes(secondary, noteMeta),
  );

  return combineDocumentCollections(
    base,
    secondary,
    markdown,
    extraNotes,
    noteMeta?.sourceUrl,
  );
}
