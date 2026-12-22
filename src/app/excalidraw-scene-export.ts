import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import {
  fetchWithCredentialFallback,
  readDocumentResponse,
} from "./document-fetch.ts";

const SCENE_CONTENTS_PATTERN = /sceneContents:("(?:\\.|[^"\\])*")/;
const MAX_SCENE_PAGE_BYTES = 32_000_000;
const MAX_IMAGE_BYTES = 32_000_000;

/** Identifies Excalidraw's shared read-only scene pages. */
export function isSharedExcalidrawSceneUrl(rawUrl: string): boolean {
  const safe = safeMediaUrl(rawUrl);

  if (!safe) {
    return false;
  }

  const url = new URL(safe);

  return (
    url.origin === "https://link.excalidraw.com" &&
    /^\/readonly\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)
  );
}

/** Reads the public scene embedded in a shared Excalidraw page. */
export function extractSharedExcalidrawScene(html: string): {
  readonly workspace: string;
  readonly scene: Record<string, unknown>;
} {
  const workspace = /\bworkspace:"([A-Za-z0-9_-]{4,64})"/.exec(html)?.[1];
  const sceneId = /\bscene:"([A-Za-z0-9_-]{4,64})"/.exec(html)?.[1];
  const contents = SCENE_CONTENTS_PATTERN.exec(html)?.[1];

  if (!workspace || !sceneId || !contents) {
    throw new Error("Shared Excalidraw scene was not found.");
  }

  const scene = externalRecord(JSON.parse(JSON.parse(contents) as string));

  if (!scene || !Array.isArray(scene.elements) || scene.type !== "excalidraw") {
    throw new Error("Invalid shared Excalidraw scene.");
  }

  return { workspace: `${workspace}/${sceneId}`, scene };
}

/** Decodes the unencrypted compressed image format used by shared scenes. */
export async function decodeSharedExcalidrawImage(bytes: Uint8Array): Promise<{
  readonly id: string;
  readonly dataURL: string;
  readonly mimeType: string;
  readonly created: number;
}> {
  const readPart = (source: Uint8Array, offset: number): Uint8Array => {
    if (offset + 4 > source.length) {
      throw new Error("Invalid Excalidraw image.");
    }

    const length = new DataView(
      source.buffer,
      source.byteOffset + offset,
      4,
    ).getUint32(0);

    if (offset + 4 + length > source.length) {
      throw new Error("Invalid Excalidraw image.");
    }

    return source.subarray(offset + 4, offset + 4 + length);
  };

  const decoder = new TextDecoder();
  const header = readPart(bytes, 4);
  const metadata = externalRecord(JSON.parse(decoder.decode(header)));

  if (metadata?.encryption !== null || metadata.compression !== "pako@2") {
    throw new Error("Unsupported Excalidraw image encoding.");
  }

  const compressed = readPart(bytes, 8 + header.length);

  const stream = new Blob([new Uint8Array(compressed)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));

  const decoded = new Uint8Array(await new Response(stream).arrayBuffer());
  const imageHeader = readPart(decoded, 4);
  const image: unknown = JSON.parse(decoder.decode(imageHeader));
  const dataURL = decoder.decode(readPart(decoded, 8 + imageHeader.length));

  return validatedExcalidrawImage(image, dataURL);
}

/** Validates the metadata and embedded image content used by both share formats. */
export function validatedExcalidrawImage(
  imageValue: unknown,
  dataURL: string,
): {
  readonly id: string;
  readonly dataURL: string;
  readonly mimeType: string;
  readonly created: number;
} {
  const image = externalRecord(imageValue);

  if (
    !image ||
    typeof image.id !== "string" ||
    typeof image.mimeType !== "string"
  ) {
    throw new Error("Invalid Excalidraw image data.");
  }

  if (
    typeof image.created !== "number" ||
    !/^data:image\/(?:png|jpeg|webp|gif|svg\+xml);/i.test(dataURL)
  ) {
    throw new Error("Invalid Excalidraw image data.");
  }

  return {
    id: image.id,
    mimeType: image.mimeType,
    created: image.created,
    dataURL,
  };
}

/** Loads each referenced image once and verifies its identifier. */
export async function loadExcalidrawImages(
  imageIds: ReadonlySet<string>,
  load: (id: string) => Promise<ReturnType<typeof validatedExcalidrawImage>>,
): Promise<Record<string, ReturnType<typeof validatedExcalidrawImage>>> {
  const entries = await Promise.all(
    [...imageIds].map(async (id) => {
      const image = await load(id);

      if (image.id !== id) {
        throw new Error("Excalidraw image identifier mismatch.");
      }

      return [id, image] as const;
    }),
  );

  return Object.fromEntries(entries);
}

export async function fetchSharedBytes(
  url: string,
  signal: AbortSignal,
  maximum: number,
): Promise<Uint8Array> {
  const response = await fetchWithCredentialFallback(url, signal);

  if (response.url && new URL(response.url).origin !== new URL(url).origin) {
    throw new Error("Unexpected Excalidraw redirect.");
  }

  if (!response.ok) {
    throw new Error(`Excalidraw request failed: HTTP ${response.status}.`);
  }

  const bytes = await readDocumentResponse(response);

  if (bytes.length > maximum) {
    throw new Error("Excalidraw response is too large.");
  }

  return bytes;
}

/** Exports a shared scene, including its separately stored images. */
export async function exportSharedExcalidrawSvg(
  url: string,
  signal: AbortSignal,
): Promise<string> {
  if (!isSharedExcalidrawSceneUrl(url)) {
    throw new Error("Invalid shared Excalidraw URL.");
  }

  const page = await fetchSharedBytes(url, signal, MAX_SCENE_PAGE_BYTES);

  const { workspace, scene } = extractSharedExcalidrawScene(
    new TextDecoder().decode(page),
  );

  const elements = scene.elements as unknown[];

  const imageIds = new Set(
    elements.flatMap((element) => {
      const record = externalRecord(element);

      if (record?.type !== "image" || record.isDeleted) {
        return [];
      }

      return typeof record.fileId === "string" &&
        /^[a-f0-9]{64,128}$/i.test(record.fileId)
        ? [record.fileId]
        : [];
    }),
  );

  const files = await loadExcalidrawImages(imageIds, async (id) => {
    const path = encodeURIComponent(`files/${workspace}/${id}`);
    const address = `https://firebasestorage.googleapis.com/v0/b/quickstart-1595168317408.appspot.com/o/${path}?alt=media`;

    return decodeSharedExcalidrawImage(
      await fetchSharedBytes(address, signal, MAX_IMAGE_BYTES),
    );
  });

  return renderExcalidrawScene({ ...scene, files });
}

/** Renders a validated scene using the extension's bundled exporter. */
export async function renderExcalidrawScene(scene: unknown): Promise<string> {
  const rendererUrl = chrome.runtime.getURL("dist/excalidraw-renderer.js");

  const renderer = (await import(rendererUrl)) as {
    renderScene: (scene: unknown) => Promise<string>;
  };

  return renderer.renderScene(scene);
}
