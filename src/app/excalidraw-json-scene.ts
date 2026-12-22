import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import {
  fetchSharedBytes,
  loadExcalidrawImages,
  renderExcalidrawScene,
  validatedExcalidrawImage,
} from "./excalidraw-scene-export.ts";

const MAX_SHARE_BYTES = 32_000_000;
const INITIALIZATION_VECTOR_BYTES = 12;
const INVALID_SHARE_FORMAT = "Invalid Excalidraw share format.";

/** Reads the identifier and encryption key from an Excalidraw share link. */
export function excalidrawJsonShare(rawUrl: string): {
  readonly id: string;
  readonly key: string;
} | null {
  const safe = safeMediaUrl(rawUrl);

  if (!safe) {
    return null;
  }

  const url = new URL(safe);
  const match = /^#json=([a-zA-Z0-9_-]+),([a-zA-Z0-9_-]+)$/.exec(url.hash);

  return url.origin === "https://excalidraw.com" && match
    ? { id: match[1], key: match[2] }
    : null;
}

function splitShareBuffer(bytes: Uint8Array): readonly Uint8Array[] {
  if (
    bytes.length < 4 ||
    new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0) !== 1
  ) {
    throw new Error(INVALID_SHARE_FORMAT);
  }

  const parts: Uint8Array[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const cursor = { offset: 4 };

  while (cursor.offset < bytes.length) {
    if (cursor.offset + 4 > bytes.length) {
      throw new Error(INVALID_SHARE_FORMAT);
    }

    const length = view.getUint32(cursor.offset);

    cursor.offset += 4;

    if (length > bytes.length - cursor.offset) {
      throw new Error(INVALID_SHARE_FORMAT);
    }

    parts.push(bytes.subarray(cursor.offset, cursor.offset + length));
    cursor.offset += length;
  }

  return parts;
}

async function decryptShare(
  key: CryptoKey,
  initializationVector: Uint8Array,
  ciphertext: Uint8Array,
): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(initializationVector) },
      key,
      new Uint8Array(ciphertext),
    ),
  );
}

async function inflateShare(bytes: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();

  const chunks: Uint8Array[] = [];
  const size = { bytes: 0 };

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      size.bytes += value.length;

      if (size.bytes > MAX_SHARE_BYTES) {
        throw new Error("Excalidraw share is too large.");
      }

      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }

  const result = new Uint8Array(size.bytes);
  const cursor = { offset: 0 };

  for (const chunk of chunks) {
    result.set(chunk, cursor.offset);
    cursor.offset += chunk.length;
  }

  return result;
}

function shareEncryptionParts(bytes: Uint8Array) {
  const [encoding, initializationVector, ciphertext, ...extra] =
    splitShareBuffer(bytes);

  if (!encoding || !initializationVector || !ciphertext) {
    throw new Error(INVALID_SHARE_FORMAT);
  }

  if (
    extra.length ||
    initializationVector.length !== INITIALIZATION_VECTOR_BYTES
  ) {
    throw new Error(INVALID_SHARE_FORMAT);
  }

  return { encoding, initializationVector, ciphertext };
}

/** Decodes the encrypted, compressed binary format used by Excalidraw share links. */
export async function decodeExcalidrawShare(
  bytes: Uint8Array,
  shareKey: string,
): Promise<{ readonly metadata: unknown; readonly data: Uint8Array }> {
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "oct", k: shareKey, alg: "A128GCM" },
    { name: "AES-GCM", length: 128 },
    false,
    ["decrypt"],
  );

  const { encoding, initializationVector, ciphertext } =
    shareEncryptionParts(bytes);

  const decoder = new TextDecoder();
  const format = externalRecord(JSON.parse(decoder.decode(encoding)));

  if (
    format?.encryption !== "AES-GCM" ||
    (format.compression !== "pako@1" && format.compression !== null)
  ) {
    throw new Error("Unsupported Excalidraw share format.");
  }

  const decrypted = await decryptShare(key, initializationVector, ciphertext);

  const unpacked = format.compression
    ? await inflateShare(decrypted)
    : decrypted;

  const [metadata, data, ...remaining] = splitShareBuffer(unpacked);

  if (!metadata || !data || remaining.length) {
    throw new Error("Invalid Excalidraw share contents.");
  }

  return { metadata: JSON.parse(decoder.decode(metadata)), data };
}

/** Exports a public Excalidraw share without waiting for the editor interface. */
export async function exportExcalidrawJsonSvg(
  url: string,
  signal: AbortSignal,
): Promise<string> {
  const share = excalidrawJsonShare(url);

  if (!share) {
    throw new Error("Invalid Excalidraw share link.");
  }

  const bytes = await fetchSharedBytes(
    `https://json.excalidraw.com/api/v2/${share.id}`,
    signal,
    MAX_SHARE_BYTES,
  );

  const decoded = await decodeExcalidrawShare(bytes, share.key);
  const decoder = new TextDecoder();
  const scene = externalRecord(JSON.parse(decoder.decode(decoded.data)));

  if (!scene || !Array.isArray(scene.elements) || scene.type !== "excalidraw") {
    throw new Error("Invalid Excalidraw scene.");
  }

  const imageIds = new Set(
    scene.elements.flatMap((element: unknown) => {
      const record = externalRecord(element);

      if (record?.type !== "image" || record.isDeleted) {
        return [];
      }

      return typeof record.fileId === "string" &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(record.fileId)
        ? [record.fileId]
        : [];
    }),
  );

  const files = await loadExcalidrawImages(imageIds, async (id) => {
    const path = encodeURIComponent(`files/shareLinks/${share.id}/${id}`);
    const address = `https://firebasestorage.googleapis.com/v0/b/excalidraw-room-persistence.appspot.com/o/${path}?alt=media`;

    const image = await decodeExcalidrawShare(
      await fetchSharedBytes(address, signal, MAX_SHARE_BYTES),
      share.key,
    );

    return validatedExcalidrawImage(image.metadata, decoder.decode(image.data));
  });

  return renderExcalidrawScene({ ...scene, files });
}
