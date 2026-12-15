import { expect, test } from "vitest";
import { currentStackElement } from "../../../../lib/materials/html-tree-stack.ts";

test("should reject an empty HTML parser stack", () => {
  expect(() => currentStackElement([])).toThrow(
    "HTML parser stack must contain its root element.",
  );
});
