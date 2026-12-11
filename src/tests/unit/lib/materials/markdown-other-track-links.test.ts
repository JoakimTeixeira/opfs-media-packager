import assert from "node:assert/strict";
import { test } from "vitest";
import { stripOtherTrackLinks } from "../../../../lib/materials/markdown-other-track-links.ts";
import {
  tiptapJsonToMarkdown,
  type TiptapEntityRef,
} from "../../../../lib/materials/topic-markdown.ts";

const PAGE_URL =
  "https://training.example/c/sample-track/sections/21/lessons/501";

test("should remove cross-track bullets while keeping sibling non-track links under a shared label", () => {
  const markdown = [
    "# 1.2 Design",
    "",
    "**References:**",
    "",
    "- [Design guide](https://docs.example/articles/sample-guide.html)",
    "- [Reference tool](https://snippets.example/example/123)",
    "  - Para membros [Supplementary reference](https://training.example/c/other-track/sections/22/lessons/602)",
    "",
    "**Shared resources:**",
    "",
    "- [Example tool](https://tools.example/)",
  ].join("\n");

  const stripped = stripOtherTrackLinks(markdown, PAGE_URL);

  assert.equal(stripped.includes("Para membros"), false);
  assert.equal(stripped.includes("Supplementary reference"), false);
  assert.equal(stripped.includes("**References:**"), true);
  assert.equal(stripped.includes("- [Design guide]"), true);
  assert.equal(stripped.includes("- [Reference tool]"), true);
  assert.equal(stripped.includes("- [Example tool]"), true);
});

test("should remove orphaned membership labels when every link beneath them points to another track", () => {
  const markdown = [
    "# 1.2 Design",
    "",
    "Main content.",
    "",
    "**Para membros**",
    "",
    "**Read more** **[Foundations](https://training.example/c/reference-track)**",
    "",
    "[Review guide](https://training.example/c/other-track/sections/22/lessons/601)",
    "",
    "Referências práticas",
    "",
    "[Leadership](https://training.example/c/another-track)",
  ].join("\n");

  assert.equal(
    stripOtherTrackLinks(markdown, PAGE_URL),
    "# 1.2 Design\n\nMain content.\n",
  );
});

test("should preserve same-track links, community article posts, and fenced code blocks", () => {
  const markdown = [
    "# Notes",
    "",
    "See [Same track](https://training.example/c/sample-track/sections/21/lessons/502)",
    "",
    "See [Extra article](https://training.example/c/community/sample-article)",
    "",
    "```markdown",
    "[Code example](https://training.example/c/other-track/sections/1/lessons/2)",
    "```",
  ].join("\n");

  assert.equal(stripOtherTrackLinks(markdown, PAGE_URL), markdown);
});

test("should handle missing pageUrl, empty markdown, or markdown with only cross-track links", () => {
  assert.equal(stripOtherTrackLinks("", PAGE_URL), "");

  assert.equal(
    stripOtherTrackLinks("# Missing URL\n", undefined),
    "# Missing URL\n",
  );

  const onlyCrossTrack = [
    "**Para membros:**",
    "",
    "[Track B](https://training.example/c/other-track)",
  ].join("\n");

  assert.equal(stripOtherTrackLinks(onlyCrossTrack, PAGE_URL), "");
});

test("should strip cross-track TipTap entity pills and orphaned membership headings via tiptapJsonToMarkdown", () => {
  const entitiesBySgid = new Map<string, TiptapEntityRef>([
    [
      "entity-topic-b",
      {
        title: "#Supplementary reference",
        url: "https://training.example/c/other-track/sections/22/lessons/602",
      },
    ],
    [
      "entity-topic-a",
      {
        title: "#Reference Topic",
        url: "https://training.example/c/other-track/sections/22/lessons/601",
      },
    ],
    [
      "entity-track-home",
      {
        title: "[Track] Linked Track",
        url: "https://training.example/c/linked-track",
      },
    ],
  ]);

  const doc = {
    type: "doc",
    content: [
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: "Reference tool",
                    marks: [
                      {
                        type: "link",
                        attrs: {
                          href: "https://snippets.example/example/spec",
                        },
                      },
                    ],
                  },
                ],
              },
              {
                type: "bulletList",
                content: [
                  {
                    type: "listItem",
                    content: [
                      {
                        type: "paragraph",
                        content: [
                          { type: "text", text: "Para membros " },
                          {
                            type: "entity",
                            attrs: { sgid: "entity-topic-b" },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Para membros",
            marks: [{ type: "bold" }],
          },
        ],
      },
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Read more ",
            marks: [{ type: "bold" }],
          },
          { type: "entity", attrs: { sgid: "entity-track-home" } },
        ],
      },
      {
        type: "paragraph",
        content: [{ type: "entity", attrs: { sgid: "entity-topic-a" } }],
      },
    ],
  };

  const rendered = tiptapJsonToMarkdown(doc, {
    title: "1.2 Design",
    pageUrl: PAGE_URL,
    entitiesBySgid,
  });

  assert.equal(
    rendered,
    "# 1.2 Design\n\n- [Reference tool](https://snippets.example/example/spec)\n",
  );
});
