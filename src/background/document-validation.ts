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
  type ExternalValue,
} from "../lib/security/external-values.ts";

function validatedFileAssetEntries(
  value: ExternalValue,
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
    value.slice(0, 100).flatMap((entry): TopicFileAsset[] => {
      const record = externalRecord(entry);
      const url = safeMediaUrl(record?.url);

      if (!record || !url) {
        return [];
      }

      const fallbackUrl = safeMediaUrl(record.fallbackUrl);
      const sourceUrl = safeMediaUrl(record.sourceUrl);

      const filename =
        boundedText(record.filename, 200).trim() || defaultFilename;

      const contentType = boundedText(record.contentType, 120).trim();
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
  value: ExternalValue,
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
  value: ExternalValue,
  kind: "image" | "pdf",
): readonly TopicFileAsset[] {
  return validatedFileAssetEntries(
    value,
    kind === "pdf" ? "document.pdf" : "image.png",
    () => kind,
  );
}

function validatedLinkAssets(
  value: ExternalValue,
  kind: "diagram" | "slides",
): readonly TopicLinkAsset[] {
  if (!Array.isArray(value)) {
    return Object.freeze([]);
  }

  const defaultTitle = kind === "diagram" ? "Excalidraw diagram" : "Slides";

  return Object.freeze(
    value.slice(0, 100).flatMap((entry): TopicLinkAsset[] => {
      const record = externalRecord(entry);
      const url = safeMediaUrl(record?.url);

      if (!record || !url) {
        return [];
      }

      const sourceUrl = safeMediaUrl(record.sourceUrl);
      const title = boundedText(record.title, 200).trim() || defaultTitle;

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

function validatedExtraNotes(
  value: ExternalValue,
): readonly TopicMarkdownNote[] {
  if (!Array.isArray(value)) {
    return Object.freeze([]);
  }

  return Object.freeze(
    value.slice(0, 20).flatMap((entry): TopicMarkdownNote[] => {
      const record = externalRecord(entry);

      const markdown =
        typeof record?.markdown === "string" && record.markdown.trim()
          ? boundedText(record.markdown, 500000)
          : "";

      if (!record || !markdown) {
        return [];
      }

      const title = boundedText(record.title, 240).trim() || "Linked note";
      const sourceUrl = safeMediaUrl(record.sourceUrl);

      return [
        Object.freeze({ title, markdown, ...(sourceUrl ? { sourceUrl } : {}) }),
      ];
    }),
  );
}

export function validatedDocumentsRecord(
  value: ExternalValue,
): TopicCompanionDocuments | undefined {
  const record = externalRecord(value);

  if (!record) {
    return undefined;
  }

  const markdown =
    typeof record.markdown === "string" && record.markdown.trim()
      ? boundedText(record.markdown, 500000)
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
