import type { TopicFileAsset } from "../lib/materials/topic-assets.ts";

const IMAGE_CONTENT_TYPES: Readonly<Record<string, string>> = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/svg": "svg",
  "image/avif": "avif",
});

const IMAGE_MIME_TYPES: Readonly<Record<string, string>> = Object.freeze({
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  avif: "image/avif",
});

const GENERIC_FILE_MIME_EXTENSIONS: Readonly<Record<string, string>> =
  Object.freeze({
    "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      "pptx",
    "application/vnd.ms-powerpoint": "ppt",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      "docx",
    "application/msword": "doc",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.ms-excel": "xls",
    "application/zip": "zip",
    "application/x-zip-compressed": "zip",
    "text/csv": "csv",
    "text/plain": "txt",
    "text/markdown": "md",
    "application/json": "json",
    "application/pdf": "pdf",
  });

export function inferImageExtension(
  filenameValue: string,
  contentType: string,
): string {
  const mimeType = contentType.split(";")[0].trim().toLowerCase();
  const extensionByMimeType = IMAGE_CONTENT_TYPES[mimeType];

  if (extensionByMimeType) {
    return extensionByMimeType;
  }

  const extensionMatch = /\.(png|jpe?g|webp|gif|svg)$/i.exec(
    filenameValue.trim(),
  );

  if (!extensionMatch) {
    return "png";
  }

  const extension = extensionMatch[1].toLowerCase();

  return extension === "jpeg" ? "jpg" : extension;
}

export function inferGenericFileExtension(
  filenameValue: string,
  contentType: string,
): string {
  const extensionMatch = /\.([a-z0-9]{2,6})$/i.exec(filenameValue.trim());

  if (extensionMatch) {
    return extensionMatch[1].toLowerCase();
  }

  const mimeType = contentType.split(";")[0].trim().toLowerCase();

  return GENERIC_FILE_MIME_EXTENSIONS[mimeType] || "bin";
}

export function genericFileMimeType(contentType: string): string {
  const mimeType = contentType.split(";")[0].trim().toLowerCase();

  return mimeType || "application/octet-stream";
}

export function resolvedFileAssetFormat(
  kind: TopicFileAsset["kind"],
  assetFilename: string,
  contentType: string,
): { readonly extension: string; readonly mimeType: string } {
  if (kind === "pdf") {
    return { extension: "pdf", mimeType: "application/pdf" };
  }

  if (kind === "image") {
    const extension = inferImageExtension(assetFilename, contentType);

    return { extension, mimeType: imageMimeType(extension) };
  }

  return {
    extension: inferGenericFileExtension(assetFilename, contentType),
    mimeType: genericFileMimeType(contentType),
  };
}

function imageMimeType(extension: string): string {
  return IMAGE_MIME_TYPES[extension] || "image/png";
}

export function isValidDocumentPayload(
  kind: TopicFileAsset["kind"],
  bytes: Uint8Array,
  contentType: string,
): boolean {
  if (!bytes.byteLength) {
    return false;
  }

  const prefix = new TextDecoder("latin1")
    .decode(bytes.subarray(0, 32))
    .trimStart()
    .toLowerCase();

  const looksHtml =
    prefix.startsWith("<html") || prefix.startsWith("<!doctype");

  if (looksHtml) {
    return false;
  }

  if (kind !== "pdf") {
    return true;
  }

  return prefix.startsWith("%pdf-") || contentType.includes("pdf");
}
