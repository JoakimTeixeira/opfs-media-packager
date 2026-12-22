import { deflateSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import {
  decodeSharedExcalidrawImage,
  extractSharedExcalidrawScene,
  isSharedExcalidrawSceneUrl,
} from "../../../app/excalidraw-scene-export.ts";

function framedPart(value: Buffer): Buffer {
  const length = Buffer.alloc(4);

  length.writeUInt32BE(value.length);

  return Buffer.concat([length, value]);
}

describe("shared Excalidraw scenes", () => {
  test("recognizes only secure shared scene links", () => {
    expect(
      isSharedExcalidrawSceneUrl(
        "https://link.excalidraw.com/readonly/example",
      ),
    ).toBe(true);

    expect(
      isSharedExcalidrawSceneUrl(
        "https://link.excalidraw.com.evil.example/readonly/example",
      ),
    ).toBe(false);

    expect(
      isSharedExcalidrawSceneUrl("http://link.excalidraw.com/readonly/example"),
    ).toBe(false);

    expect(
      isSharedExcalidrawSceneUrl("https://link.excalidraw.com/p/example"),
    ).toBe(false);
  });

  test("extracts the scene and workspace from the shared page", () => {
    const scene = {
      type: "excalidraw",
      elements: [{ type: "text", text: "Example" }],
    };

    const page = `workspace:"workspace123",scene:"scene123",sceneContents:${JSON.stringify(JSON.stringify(scene))}`;

    expect(extractSharedExcalidrawScene(page)).toEqual({
      workspace: "workspace123/scene123",
      scene,
    });

    expect(() => extractSharedExcalidrawScene("No scene")).toThrow();
  });

  test("decodes a compressed embedded image", async () => {
    const image = { id: "image123", mimeType: "image/png", created: 123 };
    const dataURL = "data:image/png;base64,AAAA";

    const payload = Buffer.concat([
      Buffer.alloc(4),
      framedPart(Buffer.from(JSON.stringify(image))),
      framedPart(Buffer.from(dataURL)),
    ]);

    const encoded = Buffer.concat([
      Buffer.alloc(4),
      framedPart(
        Buffer.from(
          JSON.stringify({ compression: "pako@2", encryption: null }),
        ),
      ),
      framedPart(deflateSync(payload)),
    ]);

    await expect(decodeSharedExcalidrawImage(encoded)).resolves.toEqual({
      ...image,
      dataURL,
    });
  });

  test("rejects malformed image payloads", async () => {
    await expect(
      decodeSharedExcalidrawImage(new Uint8Array(4)),
    ).rejects.toThrow();
  });
});
