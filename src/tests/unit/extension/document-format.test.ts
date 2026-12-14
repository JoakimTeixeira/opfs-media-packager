import { describe, expect, test } from "vitest";
import {
  genericFileMimeType,
  inferGenericFileExtension,
  inferImageExtension,
  isValidDocumentPayload,
  resolvedFileAssetFormat,
} from "../../../app/document-format.ts";

describe("companion document formats", () => {
  test("should normalize image extensions from names and media types", () => {
    expect(
      inferImageExtension("diagram.jpeg", "application/octet-stream"),
    ).toBe("jpg");

    expect(
      inferImageExtension("diagram.bin", "image/svg+xml; charset=utf-8"),
    ).toBe("svg");
  });

  test("should infer file extensions from known media types", () => {
    expect(
      inferGenericFileExtension(
        "course-material",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      ),
    ).toBe("pptx");

    expect(genericFileMimeType(" ")).toBe("application/octet-stream");
  });

  test("should keep the detected document kind when resolving its file format", () => {
    expect(
      resolvedFileAssetFormat("pdf", "course-notes.md", "text/markdown"),
    ).toEqual({ extension: "pdf", mimeType: "application/pdf" });
  });

  test("should reject empty documents and HTML error pages", () => {
    expect(
      isValidDocumentPayload("pdf", new Uint8Array(), "application/pdf"),
    ).toBe(false);

    expect(
      isValidDocumentPayload(
        "pdf",
        new TextEncoder().encode("<!doctype html><title>Error</title>"),
        "application/pdf",
      ),
    ).toBe(false);
  });

  test("should accept a PDF payload with a PDF signature", () => {
    expect(
      isValidDocumentPayload(
        "pdf",
        new TextEncoder().encode("%PDF-1.7\ncontent"),
        "application/octet-stream",
      ),
    ).toBe(true);
  });
});
