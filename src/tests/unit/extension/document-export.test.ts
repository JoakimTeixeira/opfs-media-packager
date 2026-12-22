// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDocumentExportService } from "../../../app/document-export.ts";
import { emptyTopicCompanionDocuments } from "../../../lib/materials/topic-assets.ts";

function createService(existing = new Set<string>()) {
  return createDocumentExportService({
    currentDownloadSubfolder: () => "Course",
    existingDownloads: () => existing,
    isAlreadyDownloadedFile: (filename) => existing.has(filename.toLowerCase()),
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("companion document exports", () => {
  it("collects source URLs and finds an existing image with its actual extension", () => {
    const service = createService();

    const documents = {
      ...emptyTopicCompanionDocuments(),
      pdfs: [
        {
          kind: "pdf" as const,
          filename: "Guide.pdf",
          url: "https://files.example/guide.pdf",
          sourceUrl: "https://training.example/guide",
        },
      ],
      images: [
        {
          kind: "image" as const,
          filename: "Diagram.png",
          url: "https://files.example/diagram.png",
        },
      ],
    };

    expect(service.collectDocumentSourceUrls(documents)).toEqual([
      "https://training.example/guide",
      undefined,
    ]);

    const filename = service.resolvedBatchAssetName(
      "Introduction",
      "Diagram.png",
      "png",
      "Image",
    );

    const existing = createService(
      new Set([`course/${filename.toLowerCase()}`]),
    );

    expect(
      existing.existingDocumentFilenameOnDisk(
        documents.images[0],
        "Introduction",
        "Image",
        new Set(),
      ),
    ).toBe(filename);
  });

  it("exports a diagram through a hidden frame and removes the frame", async () => {
    const sendMessage = vi.fn(async () => ({ ok: true, svg: "<svg/>" }));

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    const append = vi
      .spyOn(document.body, "append")
      .mockImplementation((...nodes) => {
        const frame = nodes[0];

        if (frame instanceof HTMLIFrameElement) {
          queueMicrotask(() => frame.dispatchEvent(new Event("load")));
        }
      });

    const result = await createService().exportLinkPayload(
      {
        kind: "diagram",
        title: "Flow",
        url: "https://excalidraw.example/diagram",
      },
      new AbortController().signal,
    );

    expect(result).toEqual({
      contents: "<svg/>",
      extension: "svg",
      mime: "image/svg+xml",
    });

    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "export-diagram-svg" }),
    );

    expect(append).toHaveBeenCalledOnce();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("removes the hidden frame when the browser export never responds", async () => {
    vi.useFakeTimers();

    vi.stubGlobal("chrome", {
      runtime: { sendMessage: () => new Promise<never>(() => {}) },
    });

    const removeFrame = vi.fn();

    vi.spyOn(document.body, "append").mockImplementation((...nodes) => {
      const frame = nodes[0];

      if (frame instanceof HTMLIFrameElement) {
        vi.spyOn(frame, "remove").mockImplementation(removeFrame);
        queueMicrotask(() => frame.dispatchEvent(new Event("load")));
      }
    });

    const pending = createService().exportLinkPayload(
      {
        kind: "diagram",
        title: "Flow",
        url: "https://excalidraw.example/diagram",
      },
      new AbortController().signal,
    );

    const assertion = expect(pending).rejects.toThrow(
      "Diagram export timed out.",
    );

    await vi.advanceTimersByTimeAsync(90_000);
    await assertion;
    expect(removeFrame).toHaveBeenCalledOnce();
  });

  it("exports slides without a selected slide parameter", async () => {
    const sendMessage = vi.fn(async () => ({
      ok: true,
      pdfBase64: btoa("%PDF-1.7"),
    }));

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    vi.spyOn(document.body, "append").mockImplementation((...nodes) => {
      const frame = nodes[0];

      if (frame instanceof HTMLIFrameElement) {
        queueMicrotask(() => frame.dispatchEvent(new Event("load")));
      }
    });

    const result = await createService().exportLinkPayload(
      {
        kind: "slides",
        title: "Deck",
        url: "https://slides.example/deck?slide=3",
      },
      new AbortController().signal,
    );

    expect(result).toMatchObject({ extension: "pdf", mime: "application/pdf" });

    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "export-slides-pdf",
        url: "https://slides.example/deck",
      }),
    );
  });

  it("exports Excalidraw presentation slides directly as PPTX without a hidden frame", async () => {
    const pptxBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]);
    const progress: number[] = [];

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('<html>scene:"2fwcloIs372"</html>', { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(pptxBytes, { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const appendSpy = vi.spyOn(document.body, "append");

    const result = await createService().exportLinkPayload(
      {
        kind: "slides",
        title: "Excalidraw Deck",
        url: "https://link.excalidraw.com/p/readonly/XoVToSQxsHvQoHWsmI6C?startFrame=LNVWtKUL5XtracFdDynDN",
      },
      new AbortController().signal,
      (percentage) => progress.push(percentage),
    );

    expect(result).toMatchObject({
      extension: "pptx",
      mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    });

    expect(result.contents).toEqual(pptxBytes);
    expect(appendSpy).not.toHaveBeenCalled();

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://link.excalidraw.com/p/readonly/XoVToSQxsHvQoHWsmI6C",
      expect.any(Object),
    );

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://export.excalidraw.com/api/v1/export/s/2fwcloIs372/format/pptx/presentation",
      expect.any(Object),
    );

    expect(progress.at(-1)).toBe(95);
  });

  it("rejects unsafe slide URLs and propagates export failures", async () => {
    const service = createService();
    const signal = new AbortController().signal;

    await expect(
      service.exportLinkPayload(
        { kind: "slides", title: "Unsafe", url: "javascript:alert(1)" },
        signal,
      ),
    ).rejects.toThrow("Unsafe slides URL");

    vi.stubGlobal("chrome", {
      runtime: {
        sendMessage: async () => ({ ok: false, error: "Access denied" }),
      },
    });

    vi.spyOn(document.body, "append").mockImplementation((...nodes) => {
      const frame = nodes[0];

      if (frame instanceof HTMLIFrameElement) {
        queueMicrotask(() => frame.dispatchEvent(new Event("load")));
      }
    });

    await expect(
      service.exportLinkPayload(
        {
          kind: "diagram",
          title: "Flow",
          url: "https://excalidraw.example/diagram",
        },
        signal,
      ),
    ).rejects.toThrow("Access denied");
  });
});
