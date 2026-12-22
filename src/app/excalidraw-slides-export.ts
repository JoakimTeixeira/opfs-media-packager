import { safeMediaUrl } from "../lib/security/security.ts";
import {
  fetchWithCredentialFallback,
  readDocumentResponse,
} from "./document-fetch.ts";

const PPTX_MIME =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const ZIP_MAGIC_P = 0x50;
const ZIP_MAGIC_K = 0x4b;

const SCENE_ID_PATTERNS = [
  /\bscene:"([A-Za-z0-9_-]{4,64})"/,
  /"scene":"([A-Za-z0-9_-]{4,64})"/,
  /scene\/([a-z0-9_-]{4,64})\/scene_links/i,
  /scene%2F([a-z0-9_-]{4,64})%2Fscene_links/i,
] as const;

export function extractExcalidrawSceneId(html: string): string | null {
  for (const pattern of SCENE_ID_PATTERNS) {
    const match = pattern.exec(html);

    if (match?.[1]) {
      return match[1];
    }
  }

  return null;
}

function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 2 && bytes[0] === ZIP_MAGIC_P && bytes[1] === ZIP_MAGIC_K
  );
}

async function fetchSafeExcalidrawResponse(
  safeUrl: string,
  signal: AbortSignal,
  labels: {
    readonly redirectError: string;
    readonly httpErrorPrefix: string;
  },
): Promise<Response> {
  const response = await fetchWithCredentialFallback(safeUrl, signal);

  if (response.url && !safeMediaUrl(response.url)) {
    throw new Error(labels.redirectError);
  }

  if (!response.ok) {
    throw new Error(`${labels.httpErrorPrefix}: HTTP ${response.status}.`);
  }

  return response;
}

export async function exportExcalidrawSlidesPptx(
  safeUrl: string,
  signal: AbortSignal,
  onProgress?: (percentage: number) => void,
): Promise<{
  readonly contents: Uint8Array;
  readonly extension: "pptx";
  readonly mime: string;
}> {
  const pageResponse = await fetchSafeExcalidrawResponse(safeUrl, signal, {
    redirectError: "Unsafe redirected Excalidraw presentation URL.",
    httpErrorPrefix: "Excalidraw presentation request failed",
  });

  const sceneId = extractExcalidrawSceneId(await pageResponse.text());

  if (!sceneId) {
    throw new Error("Could not find Excalidraw presentation scene ID.");
  }

  const exportUrl = safeMediaUrl(
    `https://export.excalidraw.com/api/v1/export/s/${encodeURIComponent(sceneId)}/format/pptx/presentation`,
  );

  if (!exportUrl) {
    throw new Error("Unsafe Excalidraw PPTX export URL.");
  }

  const pptxResponse = await fetchSafeExcalidrawResponse(exportUrl, signal, {
    redirectError: "Unsafe redirected Excalidraw PPTX URL.",
    httpErrorPrefix: "Excalidraw PPTX export failed",
  });

  const contents = await readDocumentResponse(pptxResponse, onProgress);

  if (!isZipBytes(contents)) {
    throw new Error("Invalid Excalidraw PPTX payload.");
  }

  return Object.freeze({
    contents,
    extension: "pptx",
    mime: PPTX_MIME,
  });
}
