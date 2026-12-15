import { describe, expect, test } from "vitest";
import { collectCssUrlTokens } from "../../../../lib/materials/css-url-tokens.ts";

describe("CSS URL token collection", () => {
  test("should retain quoted and unquoted URLs with their original tokens", () => {
    expect(
      collectCssUrlTokens(
        'background: url("/images/cover.png"); mask: url( /images/mask.svg );',
      ).map(({ raw, token }) => ({ raw, token })),
    ).toEqual([
      {
        raw: "/images/cover.png",
        token: 'url("/images/cover.png")',
      },
      {
        raw: "/images/mask.svg ",
        token: "url( /images/mask.svg )",
      },
    ]);
  });

  test("should retain data URLs and skip malformed tokens", () => {
    expect(
      collectCssUrlTokens('url(data:image/png;base64,abc) url("broken)').map(
        ({ raw, token }) => ({ raw, token }),
      ),
    ).toEqual([
      {
        raw: "data:image/png;base64,abc",
        token: "url(data:image/png;base64,abc)",
      },
    ]);
  });

  test("should ignore malformed quoted, unquoted, and incomplete tokens", () => {
    expect(collectCssUrlTokens('url("broken)')).toEqual([]);
    expect(collectCssUrlTokens('url(foo"bar)')).toEqual([]);
    expect(collectCssUrlTokens("url(foo")).toEqual([]);
  });

  test("should skip a nested token that belongs to a prior parsed token", () => {
    expect(collectCssUrlTokens("url(foo url(bar))")).toHaveLength(1);
  });

  test("should reject text after a quoted URL before the closing parenthesis", () => {
    expect(collectCssUrlTokens('url("image.png" extra)')).toEqual([]);
  });
});
