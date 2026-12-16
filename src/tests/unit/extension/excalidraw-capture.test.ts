// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { runExcalidrawSvgExport } from "../../../background/excalidraw-capture.ts";

const originalCreateObjectUrl = URL.createObjectURL;

afterEach(() => {
  URL.createObjectURL = originalCreateObjectUrl;
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("Excalidraw export", () => {
  it("captures the exported SVG and restores browser methods", async () => {
    vi.useFakeTimers();

    document.body.innerHTML = `
      <button data-testid="main-menu-trigger">Menu</button>
      <button data-testid="image-export-button">Export</button>
      <label><input type="radio" name="exportScale" value="1">1x</label>
      <button aria-label="Export to SVG">SVG</button>`;

    const originalClick = HTMLAnchorElement.prototype.click;

    const exportButton = document.querySelector<HTMLButtonElement>(
      '[aria-label="Export to SVG"]',
    );

    exportButton?.addEventListener("click", async () => {
      const browser = globalThis as unknown as {
        showSaveFilePicker: () => Promise<{
          createWritable: () => Promise<{
            write: (chunk: unknown) => Promise<void>;
            close: () => Promise<void>;
          }>;
        }>;
      };

      const handle = await browser.showSaveFilePicker();
      const writer = await handle.createWritable();

      await writer.write({ data: "<svg><path/></svg>" });
      await writer.close();
    });

    const result = runExcalidrawSvgExport();

    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toEqual({ ok: true, svg: "<svg><path/></svg>" });
    expect(HTMLAnchorElement.prototype.click).toBe(originalClick);
    expect(URL.createObjectURL).toBeTypeOf("function");

    expect(document.querySelector<HTMLInputElement>("input")?.checked).toBe(
      true,
    );
  });

  it("reports when the menu never loads", async () => {
    vi.useFakeTimers();
    const result = runExcalidrawSvgExport();

    await vi.advanceTimersByTimeAsync(15001);

    expect(await result).toEqual({
      ok: false,
      error: "Excalidraw menu did not load.",
    });
  });

  it("reports a missing export control and restores browser methods", async () => {
    vi.useFakeTimers();

    document.body.innerHTML =
      '<button data-testid="main-menu-trigger">Menu</button>';

    const originalClick = HTMLAnchorElement.prototype.click;
    const result = runExcalidrawSvgExport();

    await vi.advanceTimersByTimeAsync(11000);

    expect(await result).toEqual({
      ok: false,
      error: "Excalidraw export button not found.",
    });

    expect(HTMLAnchorElement.prototype.click).toBe(originalClick);
  });
});
