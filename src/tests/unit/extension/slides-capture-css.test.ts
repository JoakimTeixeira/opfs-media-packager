import { describe, expect, test } from "vitest";
import { collectSlideCssUrlTokens } from "../../../background/slides-capture.ts";

describe("slide capture CSS URL collection", () => {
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
});
