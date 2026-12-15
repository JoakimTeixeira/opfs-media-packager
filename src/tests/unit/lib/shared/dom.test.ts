// @vitest-environment happy-dom
import { expect, test } from "vitest";
import {
  dataAttributeValue,
  requireElement,
} from "../../../../lib/shared/dom.ts";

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

test.each([
  ["button", "data-icon", "download"],
  ["a", "data-href", "/c/sample/lessons/1"],
  ["img", "data-src", "https://assets.example/image.png"],
  ["div", "data-props", '{"title":"Sample"}'],
])("should read the %s element data attribute", (tag, attribute, value) => {
  const element = document.createElement(tag);

  element.setAttribute(attribute, value);

  expect(dataAttributeValue(element, attribute.replace(/^data-/, ""))).toBe(
    value,
  );
});

test("should read data attributes from SVG elements", () => {
  const element = document.createElementNS("http://www.w3.org/2000/svg", "svg");

  element.setAttribute("data-href", "/c/sample/lessons/1");

  expect(dataAttributeValue(element, "href")).toBe("/c/sample/lessons/1");
});

test("should ignore data attributes on unsupported element types", () => {
  const element = document.createElementNS(
    "http://www.w3.org/1998/Math/MathML",
    "math",
  );

  element.setAttribute("data-href", "/c/sample/lessons/1");

  expect(dataAttributeValue(element, "href")).toBeUndefined();
});
