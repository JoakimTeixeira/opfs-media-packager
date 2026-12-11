import { expect, test } from "vitest";
import { emptyTopicCompanionDocuments } from "../../../../lib/materials/topic-assets.ts";
import { recoverPdfSlideLinks } from "../../../../lib/materials/topic-pdf-recovery.ts";

test("should recover PDF exports from URL paths and retain an interactive deck with a PDF query value", () => {
  const sourceUrl = "https://training.example/topics/presentations";
  const exportUrl = "https://assets.example/sample.pptx.PDF?download=1#view";

  const deck = {
    kind: "slides" as const,
    url: "https://slides.example/guide.pdf/view?slide=1&handout=guide.pdf#start",
    title: "Interactive deck",
  };

  const documents = recoverPdfSlideLinks({
    ...emptyTopicCompanionDocuments(),
    slides: [
      { kind: "slides", url: exportUrl, title: "PDF export", sourceUrl },
      deck,
    ],
  });

  expect(documents.pdfs).toEqual([
    { kind: "pdf", url: exportUrl, filename: "sample.pptx.PDF", sourceUrl },
  ]);

  expect(documents.slides).toEqual([deck]);
});

test("should prefer the existing PDF attachment and recover each distinct export once", () => {
  const attachment = {
    kind: "pdf" as const,
    url: "https://assets.example/download/123",
    fallbackUrl: "https://assets.example/handout.pdf",
    filename: "Reference.pdf",
  };

  const companion = {
    kind: "pdf" as const,
    url: "https://assets.example/companion.pdf",
    filename: "Companion Notes.pdf",
  };

  const documents = recoverPdfSlideLinks({
    ...emptyTopicCompanionDocuments(),
    pdfs: [attachment, companion],
    slides: [
      {
        kind: "slides",
        url: "https://assets.example/companion.pdf?token=sample",
        title: "Companion Notes",
      },
      {
        kind: "slides",
        url: "https://assets.example/handout.pdf?token=sample",
        title: "Handout",
      },
      {
        kind: "slides",
        url: "https://assets.example/export.pdf?part=1",
        title: "Part one",
      },
      {
        kind: "slides",
        url: "https://assets.example/export.pdf?part=1#page=2",
        title: "Part one again",
      },
      {
        kind: "slides",
        url: "https://assets.example/export.pdf?part=2",
        title: "Part two",
      },
    ],
  });

  expect(documents.pdfs).toEqual([
    attachment,
    companion,
    {
      kind: "pdf",
      url: "https://assets.example/export.pdf?part=1",
      filename: "export.pdf",
    },
    {
      kind: "pdf",
      url: "https://assets.example/export.pdf?part=2",
      filename: "export.pdf",
    },
  ]);

  expect(documents.slides).toEqual([]);
});

test("should recover the original file fallback for a PDF preview URL", () => {
  const origin = "https://assets.example";
  const previewUrl = `${origin}/rails/active_storage/representations/redirect/sample/preview/guide.pdf`;

  const documents = recoverPdfSlideLinks({
    ...emptyTopicCompanionDocuments(),
    slides: [{ kind: "slides", url: previewUrl, title: "PDF preview" }],
  });

  expect(documents.pdfs).toEqual([
    {
      kind: "pdf",
      url: previewUrl,
      filename: "guide.pdf",
      fallbackUrl: `${origin}/rails/active_storage/blobs/redirect/sample/guide.pdf`,
    },
  ]);
});

test("should never promote a URL that fails media validation to a PDF download", () => {
  const documents = recoverPdfSlideLinks({
    ...emptyTopicCompanionDocuments(),
    slides: [
      { kind: "slides", url: "http://localhost/guide.pdf", title: "Guide" },
    ],
  });

  expect(documents.pdfs).toEqual([]);
});
