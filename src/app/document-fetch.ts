import type { TopicFileAsset } from "../lib/materials/topic-assets.ts";
import { isAbortError } from "../download-display.ts";
import { safeMediaUrl } from "../lib/security/security.ts";

import { isValidDocumentPayload } from "./document-format.ts";

const MAX_DOCUMENT_PROGRESS_PERCENT = 95;
const MIN_DOCUMENT_PROGRESS_PERCENT = 5;

export async function fetchWithCredentialFallback(
  safeUrl: string,
  signal: AbortSignal,
): Promise<Response> {
  try {
    return await fetch(safeUrl, {
      cache: "no-store",
      credentials: "include",
      redirect: "follow",
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    return fetch(safeUrl, {
      cache: "no-store",
      credentials: "omit",
      redirect: "follow",
      signal,
    });
  }
}

export async function readDocumentResponse(
  response: Response,
  onProgress?: (percentage: number) => void,
): Promise<Uint8Array> {
  const reader = response.body?.getReader();

  if (!reader) {
    const completeResponseBytes = new Uint8Array(await response.arrayBuffer());

    onProgress?.(MAX_DOCUMENT_PROGRESS_PERCENT);

    return completeResponseBytes;
  }

  const chunks: Uint8Array[] = [];
  const state = { receivedBytes: 0 };
  const totalBytes = Number(response.headers.get("content-length"));

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    if (!value) {
      continue;
    }

    chunks.push(value);
    state.receivedBytes += value.byteLength;

    onProgress?.(
      Math.min(
        MAX_DOCUMENT_PROGRESS_PERCENT,
        Math.max(
          MIN_DOCUMENT_PROGRESS_PERCENT,
          documentResponsePercentage(state.receivedBytes, totalBytes),
        ),
      ),
    );
  }

  const bytes = new Uint8Array(state.receivedBytes);
  const offsetState = { byteOffset: 0 };

  for (const chunk of chunks) {
    bytes.set(chunk, offsetState.byteOffset);
    offsetState.byteOffset += chunk.byteLength;
  }

  onProgress?.(MAX_DOCUMENT_PROGRESS_PERCENT);

  return bytes;
}

function documentResponsePercentage(
  receivedBytes: number,
  totalBytes: number,
): number {
  if (totalBytes > 0) {
    return (receivedBytes / totalBytes) * MAX_DOCUMENT_PROGRESS_PERCENT;
  }

  return (
    (receivedBytes / (receivedBytes + 1_000_000)) *
    MAX_DOCUMENT_PROGRESS_PERCENT
  );
}

async function fetchSingleDocumentCandidate(
  candidateUrl: string,
  kind: TopicFileAsset["kind"],
  fallbackContentType: string,
  signal: AbortSignal,
  onProgress?: (percentage: number) => void,
): Promise<{ readonly bytes: Uint8Array; readonly contentType: string }> {
  const safeUrl = safeMediaUrl(candidateUrl);

  if (!safeUrl) {
    throw new Error("Unsafe document URL.");
  }

  const response = await fetchWithCredentialFallback(safeUrl, signal);

  if (response.url && !safeMediaUrl(response.url)) {
    throw new Error("Unsafe redirected document URL.");
  }

  if (!response.ok) {
    throw new Error(`Document request failed: HTTP ${response.status}.`);
  }

  const responseType = (
    response.headers.get("content-type") || ""
  ).toLowerCase();

  const bytes = await readDocumentResponse(response, onProgress);

  if (!isValidDocumentPayload(kind, bytes, responseType)) {
    throw new Error(`Invalid ${kind} document payload.`);
  }

  return Object.freeze({
    bytes,
    contentType: responseType || fallbackContentType.toLowerCase(),
  });
}

export async function fetchDocumentFile(
  asset: TopicFileAsset,
  signal: AbortSignal,
  onProgress?: (percentage: number) => void,
): Promise<{ readonly bytes: Uint8Array; readonly contentType: string }> {
  const candidates = [asset.url, asset.fallbackUrl].filter(
    (value, index, all): value is string =>
      Boolean(value) && all.indexOf(value) === index,
  );

  const errorState: { lastError: unknown } = { lastError: null };

  for (const candidateUrl of candidates) {
    try {
      return await fetchSingleDocumentCandidate(
        candidateUrl,
        asset.kind,
        asset.contentType || "",
        signal,
        onProgress,
      );
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }

      errorState.lastError = error;
    }
  }

  throw errorState.lastError instanceof Error
    ? errorState.lastError
    : new Error("Could not download companion document.");
}
