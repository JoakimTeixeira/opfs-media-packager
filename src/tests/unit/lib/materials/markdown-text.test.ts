import { expect, test } from "vitest";
import { sanitizeMarkdownText } from "../../../../lib/materials/markdown-text.ts";

test("should remove invisible characters while preserving useful text", () => {
  expect(sanitizeMarkdownText("Olá\u200B mundo\t!\uFE0F")).toBe("Olá mundo !");
  expect(sanitizeMarkdownText("a\tb", { preserveTabs: true })).toBe("a\tb");
});

test("should normalize Unicode spaces and line separators", () => {
  expect(
    sanitizeMarkdownText(
      "A\u000B\u000C\u00A0\u1680\u2000\u202F\u205F\u3000B\u2028C\u2029D",
    ),
  ).toBe(`A${" ".repeat(8)}B\nC\nD`);
});

test("should remove unsafe Unicode ranges while preserving line endings", () => {
  const unsafeCharacters =
    "\u0000\u0008\u000E\u001F\u007F\u009F\u00AD\u034F\u061C\u180E\u200B\u200F\u202A\u202E\u2060\u206F\uD800\u0000\uDFFF\uE000\uF8FF\uFDD0\uFDEF\uFE00\uFE0F\uFEFF\uFFFC\uFFFF\u{E0100}\u{E01EF}\u{F0000}\u{10FFFF}";

  expect(sanitizeMarkdownText(`A${unsafeCharacters}B\r\nC`)).toBe("AB\r\nC");
});
