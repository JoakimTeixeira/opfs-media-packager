import type {
  DocumentBatchContext,
  DownloadedDocumentRecord,
} from "./document-types.ts";
import { reusedResourceDetail } from "./document-batch-state.ts";
import { canonicalDocumentUrlKey } from "../lib/materials/topic-assets.ts";

type ContentKind = "diagram" | "note";

export async function documentContentKey(
  kind: ContentKind,
  contents: string | Uint8Array,
): Promise<string> {
  const bytes =
    typeof contents === "string"
      ? new TextEncoder().encode(contents.replaceAll("\r\n", "\n").trim())
      : new Uint8Array(contents);

  const digest = await crypto.subtle.digest("SHA-256", bytes);

  const hexadecimal = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

  return `content:${kind}:${hexadecimal}`;
}

export function savedDocumentContent(
  context: DocumentBatchContext,
  key: string,
): DownloadedDocumentRecord | undefined {
  const record = context.downloadedDocumentsByKey.get(key);

  return record?.status === "downloaded" ? record : undefined;
}

export function rememberDocumentContent(
  context: DocumentBatchContext,
  key: string,
  kind: ContentKind,
  filename: string,
): void {
  context.downloadedDocumentsByKey.set(key, {
    url: "",
    canonicalKey: key,
    kind,
    filename,
    folderPath: [...context.currentFolderPath],
    status: "downloaded",
  });
}

export function reuseDocumentContent(
  context: DocumentBatchContext,
  record: DownloadedDocumentRecord,
  kind: ContentKind,
  url?: string,
): { readonly reused: string } {
  if (url) {
    context.downloadedDocumentsByKey.set(
      canonicalDocumentUrlKey(url, kind),
      record,
    );

    const folderLabel =
      record.folderPath.join("/") === context.currentFolderPath.join("/")
        ? undefined
        : record.folderPath.join(" / ");

    context.topicArtifacts.push({
      kind,
      url,
      filename: record.filename,
      alreadyDownloaded: true,
      ...(folderLabel ? { folderLabel } : {}),
    });
  }

  return {
    reused: reusedResourceDetail(
      record.folderPath,
      context.currentFolderPath,
      record.filename,
    ),
  };
}
