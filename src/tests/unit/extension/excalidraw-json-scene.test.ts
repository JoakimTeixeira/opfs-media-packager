import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, test, vi } from "vitest";
import type * as ExcalidrawSceneExport from "../../../app/excalidraw-scene-export.ts";
import {
  decodeExcalidrawShare,
  excalidrawJsonShare,
  exportExcalidrawJsonSvg,
} from "../../../app/excalidraw-json-scene.ts";

const renderer = vi.hoisted(() => ({ render: vi.fn(async () => "<svg/>") }));

vi.mock("../../../app/excalidraw-scene-export.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof ExcalidrawSceneExport>()),
  renderExcalidrawScene: renderer.render,
}));

const shareKey = Buffer.alloc(16, 7).toString("base64url");
const shareUrl = `https://excalidraw.com/#json=example,${shareKey}`;

function framedBuffers(...parts: Buffer[]): Buffer {
  return Buffer.concat([
    Buffer.alloc(4, 0).fill(1, 3),
    ...parts.flatMap((part) => {
      const length = Buffer.alloc(4);

      length.writeUInt32BE(part.length);

      return [length, part];
    }),
  ]);
}

async function encryptedShare(
  data: unknown,
  metadata: unknown = null,
): Promise<Buffer> {
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "oct", k: shareKey, alg: "A128GCM" },
    "AES-GCM",
    false,
    ["encrypt"],
  );

  const initializationVector = new Uint8Array(12);

  const payload = framedBuffers(
    Buffer.from(JSON.stringify(metadata)),
    Buffer.from(typeof data === "string" ? data : JSON.stringify(data)),
  );

  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: initializationVector },
    key,
    new Uint8Array(deflateSync(payload)),
  );

  return framedBuffers(
    Buffer.from(
      JSON.stringify({
        version: 2,
        compression: "pako@1",
        encryption: "AES-GCM",
      }),
    ),
    Buffer.from(initializationVector),
    Buffer.from(ciphertext),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Excalidraw share links", () => {
  test("accepts only the official share link format", () => {
    expect(excalidrawJsonShare(shareUrl)).toEqual({
      id: "example",
      key: shareKey,
    });

    expect(
      excalidrawJsonShare(
        `https://excalidraw.com.example/#json=example,${shareKey}`,
      ),
    ).toBeNull();

    expect(
      excalidrawJsonShare("https://excalidraw.com/#json=example"),
    ).toBeNull();
  });

  test("rejects malformed or incorrectly encrypted shares", async () => {
    await expect(
      decodeExcalidrawShare(new Uint8Array(4), shareKey),
    ).rejects.toThrow();

    const payload = await encryptedShare({ type: "excalidraw", elements: [] });

    await expect(
      decodeExcalidrawShare(payload, Buffer.alloc(16, 8).toString("base64url")),
    ).rejects.toThrow();
  });

  test("loads and decrypts embedded images before rendering the shared scene", async () => {
    const scene = {
      type: "excalidraw",
      elements: [{ type: "image", fileId: "image123" }],
      appState: {},
    };

    const sceneBytes = await encryptedShare(scene);

    const imageBytes = await encryptedShare("data:image/png;base64,AAAA", {
      id: "image123",
      mimeType: "image/png",
      created: 123,
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(new Uint8Array(sceneBytes)))
      .mockResolvedValueOnce(new Response(new Uint8Array(imageBytes)));

    vi.stubGlobal("fetch", fetchMock);

    await expect(
      exportExcalidrawJsonSvg(shareUrl, new AbortController().signal),
    ).resolves.toBe("<svg/>");

    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://json.excalidraw.com/api/v2/example",
    );

    expect(renderer.render).toHaveBeenCalledWith({
      ...scene,
      files: {
        image123: {
          id: "image123",
          mimeType: "image/png",
          created: 123,
          dataURL: "data:image/png;base64,AAAA",
        },
      },
    });
  });
});
