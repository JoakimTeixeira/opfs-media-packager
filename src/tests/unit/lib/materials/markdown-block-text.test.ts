import { expect, test } from "vitest";
import { cleanInlineBlockText } from "../../../../lib/materials/markdown-block-text.ts";

test("should preserve two-space hard breaks and remove indentation from following lines", () => {
  expect(cleanInlineBlockText("First   \n\t  second")).toBe("First  \nsecond");
});

test("should leave short whitespace runs and unindented following lines intact", () => {
  expect(cleanInlineBlockText("First  \nsecond")).toBe("First  \nsecond");
  expect(cleanInlineBlockText("First  \n  second")).toBe("First  \nsecond");
});
