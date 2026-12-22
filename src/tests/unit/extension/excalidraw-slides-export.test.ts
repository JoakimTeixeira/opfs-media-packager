import { afterEach, describe, expect, it, vi } from "vitest";
import {
  exportExcalidrawSlidesPptx,
  extractExcalidrawSceneId,
} from "../../../app/excalidraw-slides-export.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function streamResponse(
  chunks: readonly Uint8Array[],
  headers: Record<string, string> = {},
  url = "https://export.excalidraw.com/api/v1/export/s/abc123/format/pptx/presentation",
): Response {
  const totalBytes = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }

      controller.close();
    },
  });

  const response = new Response(stream, {
    status: 200,
    headers: {
      "content-length": String(totalBytes),
      ...headers,
    },
  });

  Object.defineProperty(response, "url", { value: url });

  return response;
}

describe("extractExcalidrawSceneId", () => {
  it("extracts scene id from unquoted JS state", () => {
    expect(
      extractExcalidrawSceneId(
        'l:{isActive:!0,scene:"2fwcloIs372",type:"slides"}',
      ),
    ).toBe("2fwcloIs372");
  });

  it("extracts scene id from JSON payload", () => {
    expect(extractExcalidrawSceneId('{"scene":"abc_123-XYZ"}')).toBe(
      "abc_123-XYZ",
    );
  });

  it("extracts scene id from plain preview URL path", () => {
    expect(
      extractExcalidrawSceneId(
        "https://cdn.example.com/scene/2fwcloIs372/scene_links/XoVTo/preview.png",
      ),
    ).toBe("2fwcloIs372");
  });

  it("extracts scene id from URL-encoded preview URL path", () => {
    expect(
      extractExcalidrawSceneId(
        "https://og.example.test/v1?preview=https%3A%2F%2Fcdn.example%2Fscene%2F2fwcloIs372%2Fscene_links%2FXoVTo",
      ),
    ).toBe("2fwcloIs372");
  });

  it("returns null when no scene id is present", () => {
    expect(
      extractExcalidrawSceneId("<html><body>No scene</body></html>"),
    ).toBeNull();
  });
});

describe("exportExcalidrawSlidesPptx", () => {
  const presentationUrl =
    "https://link.excalidraw.com/p/readonly/XoVToSQxsHvQoHWsmI6C";

  it("fetches presentation HTML, extracts scene id, streams PPTX with progress, and validates ZIP magic bytes", async () => {
    const part1 = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const part2 = new Uint8Array([0x01, 0x02, 0x03, 0x04]);
    const progressValues: number[] = [];

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('<html>scene:"2fwcloIs372"</html>', { status: 200 }),
      )
      .mockResolvedValueOnce(streamResponse([part1, part2]));

    vi.stubGlobal("fetch", fetchMock);

    const result = await exportExcalidrawSlidesPptx(
      presentationUrl,
      new AbortController().signal,
      (percentage) => progressValues.push(percentage),
    );

    expect(result.extension).toBe("pptx");

    expect(result.mime).toBe(
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    );

    expect(Array.from(result.contents)).toEqual([
      0x50, 0x4b, 0x03, 0x04, 0x01, 0x02, 0x03, 0x04,
    ]);

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://export.excalidraw.com/api/v1/export/s/2fwcloIs372/format/pptx/presentation",
      expect.objectContaining({ credentials: "include" }),
    );

    expect(progressValues.length).toBeGreaterThanOrEqual(2);
    expect(progressValues.at(-1)).toBe(95);
  });

  it("falls back to omitted credentials on non-abort fetch error", async () => {
    const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("CORS credential error"))
      .mockResolvedValueOnce(
        new Response('<html>scene:"2fwcloIs372"</html>', { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(zipBytes, { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const result = await exportExcalidrawSlidesPptx(
      presentationUrl,
      new AbortController().signal,
    );

    expect(result.extension).toBe("pptx");

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      presentationUrl,
      expect.objectContaining({ credentials: "omit" }),
    );
  });

  it("throws when presentation page request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("", { status: 404 })),
    );

    await expect(
      exportExcalidrawSlidesPptx(presentationUrl, new AbortController().signal),
    ).rejects.toThrow("Excalidraw presentation request failed: HTTP 404.");
  });

  it("throws when scene id cannot be extracted", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response("<html>empty</html>", { status: 200 }),
        ),
    );

    await expect(
      exportExcalidrawSlidesPptx(presentationUrl, new AbortController().signal),
    ).rejects.toThrow("Could not find Excalidraw presentation scene ID.");
  });

  it("throws when PPTX export returns HTTP error or non-ZIP payload", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('<html>scene:"2fwcloIs372"</html>', { status: 200 }),
      )
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValueOnce(
        new Response('<html>scene:"2fwcloIs372"</html>', { status: 200 }),
      )
      .mockResolvedValueOnce(new Response("not-a-zip", { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    await expect(
      exportExcalidrawSlidesPptx(presentationUrl, new AbortController().signal),
    ).rejects.toThrow("Excalidraw PPTX export failed: HTTP 500.");

    await expect(
      exportExcalidrawSlidesPptx(presentationUrl, new AbortController().signal),
    ).rejects.toThrow("Invalid Excalidraw PPTX payload.");
  });
});
