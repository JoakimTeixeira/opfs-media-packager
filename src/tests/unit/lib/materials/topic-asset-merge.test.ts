import { expect, test } from "vitest";
import {
  isLinkOnlyMarkdownStub,
  isSingleLinkStubDocuments,
  mergeTopicCompanionDocuments,
} from "../../../../lib/materials/topic-asset-merge.ts";
import { emptyTopicCompanionDocuments } from "../../../../lib/materials/topic-asset-availability.ts";
import { postNoteMaterials } from "./__fixtures__/post-note-materials.ts";

test("should preserve the primary note and deduplicate companion materials", () => {
  const primary = { ...emptyTopicCompanionDocuments(), markdown: "# Lesson\n" };

  const merged = mergeTopicCompanionDocuments(primary, postNoteMaterials, {
    secondaryAsExtraNote: {
      title: "Linked post",
      sourceUrl: "https://training.example/post",
    },
  });

  expect(merged?.markdown).toBe("# Lesson\n");
  expect(merged?.extraNotes).toHaveLength(2);
  expect(merged?.images).toHaveLength(1);
  expect(merged?.images?.[0]?.sourceUrl).toBe("https://training.example/post");
});

test("should return no materials for empty input", () => {
  expect(mergeTopicCompanionDocuments(null, null)).toBeUndefined();

  expect(
    mergeTopicCompanionDocuments(emptyTopicCompanionDocuments(), null),
  ).toBeUndefined();

  const withFiles = mergeTopicCompanionDocuments(
    {
      ...emptyTopicCompanionDocuments(),
      files: [
        {
          kind: "pptx",
          url: "https://assets.example.net/token-1",
          filename: "Deck.pptx",
        },
      ],
    },
    {
      ...emptyTopicCompanionDocuments(),
      files: [
        {
          kind: "pptx",
          url: "https://assets.example.net/token-1/",
          filename: "Deck.pptx",
        },
        {
          kind: "docx",
          url: "https://assets.example.net/token-2",
          filename: "Guide.docx",
        },
      ],
    },
  );

  expect(withFiles?.files).toHaveLength(2);
});

test("should detect link-only Topic markdown stubs", () => {
  expect(
    isLinkOnlyMarkdownStub(
      "# 1.4 Topic\n\n[Acessar a aula gravada](https://training.example/c/aulas/parte-4)\n",
    ),
  ).toBe(true);

  expect(
    isLinkOnlyMarkdownStub(
      "# 1.4 Topic\n\n- [Aula](https://training.example/c/aulas/parte-4)\n",
    ),
  ).toBe(true);

  expect(
    isLinkOnlyMarkdownStub("# 1.4 Topic\n\nhttps://training.example/video\n"),
  ).toBe(true);

  expect(
    isLinkOnlyMarkdownStub("# 1.4 Topic\n\n[Broken link](not-http)\n"),
  ).toBe(false);

  expect(isLinkOnlyMarkdownStub("# 1.4 Topic\n\n[Missing href]\n")).toBe(false);

  expect(
    isLinkOnlyMarkdownStub(
      "# 1.4 Topic\n\n- [Aula](https://training.example/c/aulas/parte-4)\n- https://training.example/link\n",
    ),
  ).toBe(false);

  expect(
    isSingleLinkStubDocuments({
      ...emptyTopicCompanionDocuments(),
      markdown: "# 1.4 Topic\n\n[Aula](https://training.example/post)\n",
    }),
  ).toBe(true);

  expect(
    isSingleLinkStubDocuments({
      ...emptyTopicCompanionDocuments(),
      markdown: "# 1.4 Topic\n\n[Aula](https://training.example/post)\n",
      images: [
        {
          kind: "image",
          url: "https://assets.example.net/img.png",
          filename: "img.png",
        },
      ],
    }),
  ).toBe(false);

  expect(
    isLinkOnlyMarkdownStub(
      "# 1.4 Topic\n\nIntro prose.\n\n[Aula](https://training.example/c/aulas/parte-4)\n",
    ),
  ).toBe(false);

  expect(isLinkOnlyMarkdownStub("# 1.4 Topic\n")).toBe(false);
  expect(isLinkOnlyMarkdownStub("")).toBe(false);
});

test("should promote secondary video markdown and files when preferSecondaryMarkdown is true", () => {
  const stub = {
    ...emptyTopicCompanionDocuments(),
    markdown: "# 1.4 Topic\n\n[Aula](https://training.example/post)\n",
  };

  const merged = mergeTopicCompanionDocuments(stub, postNoteMaterials, {
    preferSecondaryMarkdown: true,
    secondaryAsExtraNote: {
      title: "Should not become extra note",
      sourceUrl: "https://training.example/post",
    },
  });

  expect(merged?.markdown).toBe(postNoteMaterials.markdown);
  expect(merged?.extraNotes).toHaveLength(1);
  expect(merged?.images?.[0]?.sourceUrl).toBeUndefined();
});
