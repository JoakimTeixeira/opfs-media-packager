// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureSlidesPage } from "../../../background/slides-capture-page.ts";

function mockCapture() {
  vi.useFakeTimers();

  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });

  const drawImage = vi.fn();
  const fillRect = vi.fn();

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
    fillRect,
  } as unknown as CanvasRenderingContext2D);

  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
    "data:image/jpeg;base64,frame",
  );

  const sources: string[] = [];

  class RasterImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(value: string) {
      sources.push(value);
      this.onload?.();
    }
  }
  vi.stubGlobal("Image", RasterImage);

  return { drawImage, fillRect, sources };
}

afterEach(() => {
  document.body.innerHTML = "";
  document.head.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("slide page capture", () => {
  it("resets a slide deck and captures every slide in order", async () => {
    const capture = mockCapture();

    document.body.innerHTML =
      '<div class="slide">First</div><div class="slide active">Second</div><button id="next">Next</button>';

    const result = captureSlidesPage();

    await vi.runAllTimersAsync();

    await expect(result).resolves.toEqual({
      ok: true,
      frames: ["data:image/jpeg;base64,frame", "data:image/jpeg;base64,frame"],
    });

    expect(capture.drawImage).toHaveBeenCalledTimes(2);

    expect(
      document.querySelectorAll(".slide")[1].classList.contains("active"),
    ).toBe(true);

    expect(decodeURIComponent(capture.sources[0])).toContain(
      'class="slide active"',
    );

    expect(decodeURIComponent(capture.sources[1])).toContain("Second");
  });

  it("uses the Reveal API to advance a presentation", async () => {
    mockCapture();

    document.body.innerHTML =
      '<div class="reveal"><div class="slides"><section>One</section><section>Two</section></div></div>';

    const slide = vi.fn();

    vi.stubGlobal("Reveal", { slide });
    const result = captureSlidesPage();

    await vi.runAllTimersAsync();
    expect((await result).ok).toBe(true);
    expect(slide).toHaveBeenCalledWith(1);
  });

  it("reports rasterization and canvas failures", async () => {
    mockCapture();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

    await expect(captureSlidesPage()).resolves.toEqual({
      ok: false,
      error: "Could not acquire 2D canvas for slide.",
    });

    class FailedImage {
      onerror: (() => void) | null = null;
      set src(_value: string) {
        this.onerror?.();
      }
    }
    vi.stubGlobal("Image", FailedImage);

    await expect(captureSlidesPage()).resolves.toEqual({
      ok: false,
      error: "Could not rasterize slide SVG.",
    });
  });
});

it("inlines fetched slide images and CSS assets while retaining failed resources", async () => {
  const capture = mockCapture();

  const fetchAsset = vi.fn(async (url: string) => {
    if (url.includes("missing")) {
      throw new Error("Unavailable");
    }

    return { ok: true, blob: async () => new Blob(["image"]) } as Response;
  });

  class DataReader {
    result = "data:image/png;base64,aW1hZ2U=";
    onload: (() => void) | null = null;
    readAsDataURL() {
      this.onload?.();
    }
  }
  vi.stubGlobal("fetch", fetchAsset);
  vi.stubGlobal("FileReader", DataReader);

  document.head.innerHTML =
    "<style>@font-face { font-family: Extra; unicode-range: U+0400; } .slide { background: url(https://assets.example/background.png); } .missing { background: url(https://assets.example/missing.png); }</style>";

  document.body.innerHTML =
    '<img src="https://assets.example/diagram.png"><img src="https://assets.example/diagram.png"><div>Slide</div>';

  await expect(captureSlidesPage()).resolves.toMatchObject({
    ok: true,
    frames: ["data:image/jpeg;base64,frame"],
  });

  const svg = decodeURIComponent(capture.sources[0]);

  expect(svg).toContain("data:image/png;base64,aW1hZ2U=");
  expect(svg).toContain("https://assets.example/missing.png");
  expect(svg).not.toContain("U+0400");

  expect(
    fetchAsset.mock.calls.filter(([url]) => url.includes("diagram")),
  ).toHaveLength(1);
});

it("advances Reveal slides with a keyboard when the API is unavailable", async () => {
  mockCapture();

  document.body.innerHTML =
    '<div class="reveal"><div class="slides"><section>One</section><section>Two</section></div></div>';

  const keydown = vi.fn();

  document.body.addEventListener("keydown", keydown);
  const result = captureSlidesPage();

  await vi.runAllTimersAsync();
  expect((await result).ok).toBe(true);
  expect(keydown).toHaveBeenCalledOnce();
  document.body.removeEventListener("keydown", keydown);
});
