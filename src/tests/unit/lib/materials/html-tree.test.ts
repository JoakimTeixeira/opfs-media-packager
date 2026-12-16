import { expect, test } from "vitest";
import { parseHtmlToElements } from "../../../../lib/materials/html-tree.ts";

test("should decode text and discard script and file-card content", () => {
  const nodes = parseHtmlToElements(
    '<p>Hello &amp; welcome</p><script>bad()</script><div data-testid="editor-content-blocks-file-card">hidden</div>',
  );

  expect(nodes).toEqual([
    {
      kind: "element",
      tag: "p",
      attrs: {},
      skip: false,
      children: [{ kind: "text", text: "Hello & welcome" }],
    },
  ]);
});

test("should parse quoted, unquoted, and boolean HTML attributes", () => {
  expect(
    parseHtmlToElements(
      "<a DATA-label=\"First &amp; second\" href=relative-path disabled title='a value'>Link</a>",
    ),
  ).toEqual([
    {
      kind: "element",
      tag: "a",
      attrs: {
        "data-label": "First & second",
        href: "relative-path",
        disabled: "",
        title: "a value",
      },
      skip: false,
      children: [{ kind: "text", text: "Link" }],
    },
  ]);
});

test("should handle an unclosed raw HTML element without exposing its contents", () => {
  expect(parseHtmlToElements("<script>unfinished code")).toEqual([]);
});

test("should recover after a malformed tag contains another opening delimiter", () => {
  expect(parseHtmlToElements("<p x=<div>value</div>")).toContainEqual({
    kind: "element",
    tag: "div",
    attrs: {},
    skip: false,
    children: [{ kind: "text", text: "value" }],
  });
});

test("should retain line breaks and recover from omitted list item closing tags", () => {
  const nodes = parseHtmlToElements("<ul><li>One<br>two<li>Three</ul>");

  expect(nodes).toHaveLength(1);
  const list = nodes[0];

  expect(list.kind).toBe("element");

  if (list.kind !== "element") {
    throw new Error("Expected a list element");
  }

  expect(list.children).toHaveLength(2);
});

test("should preserve an incomplete opening tag as text", () => {
  expect(parseHtmlToElements("<p")).toEqual([
    { kind: "text", text: "<" },
    { kind: "text", text: "p" },
  ]);
});
