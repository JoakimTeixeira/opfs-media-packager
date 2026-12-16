import {
  countTopicCompanionDocuments,
  inferAttachedDocumentKind,
  isAttachedDocumentKind,
  type TopicCompanionDocuments,
  type TopicFileAsset,
  type TopicLinkAsset,
  type TopicMarkdownNote,
} from "../lib/materials/topic-assets.ts";
import { recoverPdfSlideLinks } from "../lib/materials/topic-pdf-recovery.ts";
import { boundedText, safeMediaUrl } from "../lib/security/security.ts";
import {
  externalRecord,
  type ExternalRecord,
} from "../lib/security/external-values.ts";

const MAX_FILE_ASSET_COUNT = 100;
const MAX_FILENAME_LENGTH = 200;
const MAX_CONTENT_TYPE_LENGTH = 120;
const MAX_LINK_ASSET_COUNT = 100;
const MAX_LINK_TITLE_LENGTH = 200;
const MAX_EXTRA_NOTE_COUNT = 20;
const MAX_NOTE_MARKDOWN_LENGTH = 500000;
const MAX_NOTE_TITLE_LENGTH = 240;

function validatedFileAssetEntries(
  value: unknown,
  defaultFilename: string,
  resolveKind: (
    record: ExternalRecord,
    filename: string,
    contentType: string,
  ) => TopicFileAsset["kind"],
): readonly TopicFileAsset[] {
  if (!Array.isArray(value)) {
    return Object.freeze([]);
  }

  return Object.freeze(
    value.slice(0, MAX_FILE_ASSET_COUNT).flatMap((entry): TopicFileAsset[] => {
      const record = externalRecord(entry);
      const url = safeMediaUrl(record?.url);

      if (!record || !url) {
        return [];
      }

      const fallbackUrl = safeMediaUrl(record.fallbackUrl);
      const sourceUrl = safeMediaUrl(record.sourceUrl);

      const filename =
        boundedText(record.filename, MAX_FILENAME_LENGTH).trim() ||
        defaultFilename;

      const contentType = boundedText(
        record.contentType,
        MAX_CONTENT_TYPE_LENGTH,
      ).trim();

      const kind = resolveKind(record, filename, contentType);

      return [
        Object.freeze({
          kind,
          url,
          ...(fallbackUrl ? { fallbackUrl } : {}),
          ...(sourceUrl ? { sourceUrl } : {}),
          filename,
          ...(contentType ? { contentType } : {}),
        }),
      ];
    }),
  );
}

function validatedAttachedFileAssets(
  value: unknown,
): readonly TopicFileAsset[] {
  return validatedFileAssetEntries(
    value,
    "document.bin",
    (record, filename, contentType) =>
      isAttachedDocumentKind(record.kind)
        ? record.kind
        : inferAttachedDocumentKind(filename, contentType),
  );
}

function validatedFileAssets(
  value: unknown,
  kind: "image" | "pdf",
): readonly TopicFileAsset[] {
  return validatedFileAssetEntries(
    value,
    kind === "pdf" ? "document.pdf" : "image.png",
    () => kind,
  );
}

function validatedLinkAssets(
  value: unknown,
  kind: "diagram" | "slides",
): readonly TopicLinkAsset[] {
  if (!Array.isArray(value)) {
    return Object.freeze([]);
  }

  const defaultTitle = kind === "diagram" ? "Excalidraw diagram" : "Slides";

  return Object.freeze(
    value.slice(0, MAX_LINK_ASSET_COUNT).flatMap((entry): TopicLinkAsset[] => {
      const record = externalRecord(entry);
      const url = safeMediaUrl(record?.url);

      if (!record || !url) {
        return [];
      }

      const sourceUrl = safeMediaUrl(record.sourceUrl);

      const title =
        boundedText(record.title, MAX_LINK_TITLE_LENGTH).trim() || defaultTitle;

      return [
        Object.freeze({
          kind,
          url,
          ...(sourceUrl ? { sourceUrl } : {}),
          title,
        }),
      ];
    }),
  );
}

function validatedExtraNotes(value: unknown): readonly TopicMarkdownNote[] {
  if (!Array.isArray(value)) {
    return Object.freeze([]);
  }

  return Object.freeze(
    value
      .slice(0, MAX_EXTRA_NOTE_COUNT)
      .flatMap((entry): TopicMarkdownNote[] => {
        const record = externalRecord(entry);

        const markdown =
          typeof record?.markdown === "string" && record.markdown.trim()
            ? boundedText(record.markdown, MAX_NOTE_MARKDOWN_LENGTH)
            : "";

        if (!record || !markdown) {
          return [];
        }

        const title =
          boundedText(record.title, MAX_NOTE_TITLE_LENGTH).trim() ||
          "Linked note";

        const sourceUrl = safeMediaUrl(record.sourceUrl);

        return [
          Object.freeze({
            title,
            markdown,
            ...(sourceUrl ? { sourceUrl } : {}),
          }),
        ];
      }),
  );
}

export function validatedDocumentsRecord(
  value: unknown,
): TopicCompanionDocuments | undefined {
  const record = externalRecord(value);

  if (!record) {
    return undefined;
  }

  const markdown =
    typeof record.markdown === "string" && record.markdown.trim()
      ? boundedText(record.markdown, MAX_NOTE_MARKDOWN_LENGTH)
      : "";

  const extraNotes = validatedExtraNotes(record.extraNotes);
  const files = validatedAttachedFileAssets(record.files);

  const documents = recoverPdfSlideLinks({
    markdown,
    images: validatedFileAssets(record.images, "image"),
    pdfs: validatedFileAssets(record.pdfs, "pdf"),
    ...(files.length ? { files } : {}),
    diagrams: validatedLinkAssets(record.diagrams, "diagram"),
    slides: validatedLinkAssets(record.slides, "slides"),
    ...(extraNotes.length ? { extraNotes } : {}),
  });

  return countTopicCompanionDocuments(documents) > 0 ? documents : undefined;
}
