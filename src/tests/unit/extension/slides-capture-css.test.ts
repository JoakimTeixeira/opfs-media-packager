// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import {
  collectSlideCssUrlTokens,
  runHeadlessSlidesCapture,
} from "../../../background/slides-capture.ts";
import { captureSlidesPage } from "../../../background/slides-capture-page.ts";
import { replaceSlideCssUrls } from "../../../background/slides-capture-css.ts";

describe("slide capture CSS URL collection", () => {
  test("rewrites repeated URL tokens and preserves unavailable assets", () => {
    const css =
      'a: url("/cover.png"); b: url(/cover.png); c: url(#clip); d: url(/missing.png)';

    expect(
      replaceSlideCssUrls(
        css,
        "https://slides.example.test/course/",
        new Map([
          [
            "https://slides.example.test/cover.png",
            "data:image/png;base64,abc",
          ],
        ]),
      ),
    ).toBe(
      'a: url("data:image/png;base64,abc"); b: url("data:image/png;base64,abc"); c: url(#clip); d: url(/missing.png)',
    );
  });

  test("should group repeated quoted and unquoted asset URLs by resolved address", () => {
    expect(
      collectSlideCssUrlTokens(
        'background: url("/images/cover.png"); mask: url(/images/cover.png);',
        "https://slides.example.test/course/",
      ),
    ).toEqual(
      new Map([
        [
          "https://slides.example.test/images/cover.png",
          ['url("/images/cover.png")', "url(/images/cover.png)"],
        ],
      ]),
    );
  });

  test("should skip data, fragment, and malformed CSS URL tokens", () => {
    expect(
      collectSlideCssUrlTokens(
        'background: url(data:image/png;base64,abc); mask: url(#clip); border-image: url("broken);',
        "https://slides.example.test/course/",
      ),
    ).toEqual(new Map());
  });

  test("should capture a single page when the document has no slide deck", async () => {
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { ready: Promise.resolve() },
    });

    const canvasContext = {
      fillStyle: "",
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    };

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => canvasContext as never,
    );

    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/jpeg;base64,slide",
    );

    class ImageStub {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_source: string) {
        this.onload?.();
      }
    }

    vi.stubGlobal("Image", ImageStub);

    await expect(captureSlidesPage()).resolves.toEqual({
      ok: true,
      frames: ["data:image/jpeg;base64,slide"],
    });

    await expect(runHeadlessSlidesCapture()).resolves.toEqual({
      ok: true,
      frames: ["data:image/jpeg;base64,slide"],
    });
  });
});
