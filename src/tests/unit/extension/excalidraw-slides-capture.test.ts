// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { runExcalidrawSlidesPptxExport } from "../../../background/excalidraw-slides-capture.ts";

const PPTX_MIME =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mountPresentationToolbar(onDownloadClick: () => void) {
  const toolbar = document.createElement("div");

  toolbar.id = "presentation-toolbar";

  const counterButton = document.createElement("button");

  counterButton.setAttribute("aria-haspopup", "dialog");
  counterButton.textContent = "Slide 1/11";

  const downloadButton = document.createElement("button");

  downloadButton.setAttribute("aria-haspopup", "dialog");

  downloadButton.append(
    document.createElementNS("http://www.w3.org/2000/svg", "svg"),
  );

  downloadButton.addEventListener("click", onDownloadClick);

  toolbar.append(counterButton, downloadButton);
  document.body.append(toolbar);

  return { toolbar, downloadButton };
}

describe("Excalidraw presentation PPTX export", () => {
  it("opens the toolbar dialog, clicks Save as PPTX, and captures the PPTX blob", async () => {
    vi.useFakeTimers();

    const createObjectUrl = vi.fn(
      () => "blob:https://link.excalidraw.com/pptx",
    );

    const revokeObjectUrl = vi.fn();

    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: createObjectUrl,
    });

    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: revokeObjectUrl,
    });

    const pptxBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x41, 0x42]);

    mountPresentationToolbar(() => {
      const dialog = document.createElement("div");

      dialog.setAttribute("role", "dialog");

      const pptxButton = document.createElement("button");

      pptxButton.textContent = "Save as PPTX";

      pptxButton.addEventListener("click", () => {
        const blob = new Blob([pptxBytes], { type: PPTX_MIME });
        const link = document.createElement("a");

        link.href = URL.createObjectURL(blob);
        link.download = "slides.pptx";
        link.click();
      });

      dialog.append(pptxButton);
      document.body.append(dialog);
    });

    const pending = runExcalidrawSlidesPptxExport();

    await vi.runAllTimersAsync();
    const result = await pending;

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(atob(result.pptxBase64)).toBe("PK\u0003\u0004AB");
    }
  });

  it("reports when the presentation toolbar or Save as PPTX button is missing", async () => {
    vi.useFakeTimers();

    const missingToolbar = runExcalidrawSlidesPptxExport();

    await vi.runAllTimersAsync();

    await expect(missingToolbar).resolves.toEqual({
      ok: false,
      error: "Excalidraw presentation toolbar did not load.",
    });

    mountPresentationToolbar(() => {});
    const missingButton = runExcalidrawSlidesPptxExport();

    await vi.runAllTimersAsync();

    await expect(missingButton).resolves.toEqual({
      ok: false,
      error: "Excalidraw Save as PPTX button not found.",
    });
  });
});
