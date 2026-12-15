import { describe, expect, test } from "vitest";
import { validatedDocumentsRecord } from "../../../background/document-validation.ts";

describe("page document validation", () => {
  test("should retain safe documents and discard local-network addresses", () => {
    const documents = validatedDocumentsRecord({
      markdown: "Lesson notes",
      pdfs: [
        {
          url: "https://materials.example.test/handout.pdf",
          filename: "handout.pdf",
        },
        { url: "http://127.0.0.1/private.pdf", filename: "private.pdf" },
      ],
    });

    expect(documents?.pdfs).toEqual([
      expect.objectContaining({
        kind: "pdf",
        url: "https://materials.example.test/handout.pdf",
        filename: "handout.pdf",
      }),
    ]);
  });

  test("should reject payloads without recognized companion documents", () => {
    expect(
      validatedDocumentsRecord({ files: [{ url: "javascript:alert(1)" }] }),
    ).toBeUndefined();
  });
});
