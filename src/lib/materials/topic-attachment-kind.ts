import type { ExternalValue } from "../security/external-values.ts";
import type { AttachedDocumentKind } from "./topic-asset-types.ts";

const ATTACHED_DOCUMENT_EXTENSION_KINDS: Readonly<
  Record<string, AttachedDocumentKind>
> = Object.freeze({
  pptx: "pptx",
  ppt: "pptx",
  docx: "docx",
  doc: "docx",
  xlsx: "xlsx",
  xls: "xlsx",
  csv: "csv",
  md: "md",
  markdown: "md",
  txt: "txt",
  zip: "zip",
  json: "json",
});

const ATTACHED_DOCUMENT_MIME_KINDS: Readonly<
  Record<string, AttachedDocumentKind>
> = Object.freeze({
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "pptx",
  "application/vnd.ms-powerpoint": "pptx",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/msword": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-excel": "xlsx",
  "text/csv": "csv",
  "text/markdown": "md",
  "text/plain": "txt",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
  "application/json": "json",
});

const VALID_ATTACHED_DOCUMENT_KINDS: ReadonlySet<string> = new Set([
  "pptx",
  "docx",
  "xlsx",
  "csv",
  "md",
  "txt",
  "zip",
  "json",
  "document",
]);

export function isAttachedDocumentKind(
  value: ExternalValue,
): value is AttachedDocumentKind {
  return typeof value === "string" && VALID_ATTACHED_DOCUMENT_KINDS.has(value);
}

/**
 * Infers a specific document format kind from a filename extension or MIME type.
 */
export function inferAttachedDocumentKind(
  filename: string,
  contentType: string,
): AttachedDocumentKind {
  const extensionMatch = /\.([a-z0-9]{2,8})$/i.exec(filename.trim());

  if (extensionMatch) {
    const kindByExtension =
      ATTACHED_DOCUMENT_EXTENSION_KINDS[extensionMatch[1].toLowerCase()];

    if (kindByExtension) {
      return kindByExtension;
    }
  }

  const mimeType = contentType.split(";")[0].trim().toLowerCase();

  return ATTACHED_DOCUMENT_MIME_KINDS[mimeType] ?? "document";
}
