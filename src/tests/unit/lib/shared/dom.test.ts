// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { requireElement } from "../../../../lib/shared/dom.ts";

test("should return the requested element with its specific DOM type", () => {
  document.body.innerHTML = '<button id="download-action">Download</button>';

  expect(
    requireElement<HTMLButtonElement>("#download-action").textContent,
  ).toBe("Download");
});

test("should explain when a required page element is missing", () => {
  document.body.replaceChildren();

  expect(() => requireElement("#missing-action")).toThrow(
    "Missing required element: #missing-action",
  );
});
