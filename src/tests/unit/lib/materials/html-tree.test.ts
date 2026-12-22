import { expect, test } from "vitest";
import { parseHtmlToElements } from "../../../../lib/materials/html-tree.ts";
import { htmlBodyToMarkdown } from "../../../../lib/materials/topic-markdown.ts";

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

test("should skip TipTap node-file and file-wrapper transcript preview widgets", () => {
  const html = [
    "<h2>Aula</h2>",
    "<p>Resumo da aula.</p>",
    '<div class="react-renderer node-file" contenteditable="false">',
    '<div id="file-wrapper" class="group relative" data-node-view-wrapper="">',
    '<media-theme><video src="blob:x"></video></media-theme>',
    "<div>",
    "<span>00:00</span>",
    "<div>Fala pessoal, na aula de hoje a gente vai dar</div>",
    '<button type="button">Mostrar transcrição</button>',
    "</div>",
    "</div>",
    "</div>",
    '<div id="file-wrapper"><p>Transcript snippet</p></div>',
    "<h2>Referências</h2>",
    '<p><a href="https://example.test/book">Livro</a></p>',
  ].join("");

  expect(htmlBodyToMarkdown(html)).toBe(
    "## Aula\n\nResumo da aula.\n\n## Referências\n\n[Livro](https://example.test/book)\n",
  );
});
