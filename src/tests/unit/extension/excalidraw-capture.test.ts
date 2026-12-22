// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { runExcalidrawSvgExport } from "../../../background/excalidraw-capture.ts";
import { waitForExcalidrawDrawing } from "../../../background/excalidraw-drawing-readiness.ts";

const originalCreateObjectUrl = URL.createObjectURL;

afterEach(() => {
  vi.unstubAllGlobals();
  URL.createObjectURL = originalCreateObjectUrl;
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("Excalidraw export", () => {
  it("waits for the shared drawing to settle and selects SVG before exporting", async () => {
    vi.useFakeTimers();

    vi.stubGlobal(
      "location",
      new URL("https://excalidraw.com/#json=example,key"),
    );

    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      {
        name: "https://json.excalidraw.com/api/v2/example",
        responseEnd: 10,
      } as unknown as PerformanceEntry,
    ]);

    const drawing = { painted: false };

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      clearRect: () => {},
      drawImage: () => {},
      getImageData: () => ({
        data: new Uint8ClampedArray([10, 20, 30, drawing.painted ? 255 : 0]),
      }),
    } as unknown as CanvasRenderingContext2D);

    document.body.innerHTML = `
      <canvas class="excalidraw__canvas static" width="100" height="100"></canvas>
      <button data-testid="main-menu-trigger">Menu</button>
      <button data-testid="image-export-button">Export</button>
      <input type="radio" name="exportFileType" aria-label="SVG">
    `;

    const menuClick = vi.fn();

    document
      .querySelector('[data-testid="main-menu-trigger"]')
      ?.addEventListener("click", menuClick);

    document
      .querySelector('input[aria-label="SVG"]')
      ?.addEventListener("click", () => {
        const button = document.createElement("button");

        button.setAttribute("aria-label", "Export to SVG");

        button.addEventListener("click", () => {
          URL.createObjectURL(
            new Blob(["<svg><path/></svg>"], { type: "image/svg+xml" }),
          );
        });

        document.body.append(button);
      });

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:example");

    const result = (async () => {
      if (!(await waitForExcalidrawDrawing())) {
        return { ok: false };
      }

      return runExcalidrawSvgExport();
    })();

    await vi.advanceTimersByTimeAsync(1000);
    expect(menuClick).not.toHaveBeenCalled();

    drawing.painted = true;
    await vi.advanceTimersByTimeAsync(1600);
    expect(menuClick).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(menuClick).toHaveBeenCalledOnce();
    expect(await result).toEqual({ ok: true, svg: "<svg><path/></svg>" });
  });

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
