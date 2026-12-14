import { describe, expect, test } from "vitest";
import {
  fileAssetFallbackStem,
  peekUniqueDocumentFilename,
  uniqueDocumentFilename,
} from "../../../app/document-batch-state.ts";

describe("document batch filename rules", () => {
  test("should reserve a case-insensitive collision-safe filename", () => {
    const usedFilenames = new Set(["lesson notes.pdf"]);

    expect(peekUniqueDocumentFilename("Lesson Notes.pdf", usedFilenames)).toBe(
      "Lesson Notes (2).pdf",
    );

    expect(uniqueDocumentFilename("Lesson Notes.pdf", usedFilenames)).toBe(
      "Lesson Notes (2).pdf",
    );

    expect(usedFilenames.has("lesson notes (2).pdf")).toBe(true);
  });

  test("should keep the original filename when no collision exists", () => {
    expect(peekUniqueDocumentFilename("Slides.pdf", new Set())).toBe(
      "Slides.pdf",
    );
  });

  test("should use the matching fallback label for each companion file type", () => {
    expect(fileAssetFallbackStem("image", 1)).toBe("Image 2");
    expect(fileAssetFallbackStem("pptx", 0)).toBe("Presentation");
    expect(fileAssetFallbackStem("pdf", 2)).toBe("Document 3");
  });
});
