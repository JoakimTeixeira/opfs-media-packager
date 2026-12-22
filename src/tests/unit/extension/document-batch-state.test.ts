import { describe, expect, test, vi } from "vitest";
import {
  fileAssetFallbackStem,
  peekUniqueDocumentFilename,
  runOptionalDocumentStep,
  settleDocumentResource,
  tryReuseDownloadedDocument,
  uniqueDocumentFilename,
} from "../../../app/document-batch-state.ts";
import type { DocumentBatchContext } from "../../../app/document-types.ts";

function createBatchContext(
  overrides: Partial<DocumentBatchContext> = {},
): DocumentBatchContext {
  return {
    topicTitle: "1.1 Topic",
    topicOrder: 0,
    extraNoteOrdinals: [],
    ordinalBySource: new Map(),
    signal: new AbortController().signal,
    usedFilenames: new Set(),
    downloadedDocumentsByKey: new Map(),
    topicArtifacts: [],
    currentFolderPath: ["Course"],
    warnings: [],
    resourceIdFor: () => "topic-0-pdf-0",
    onResourceState: vi.fn(),
    activeResourceId: "topic-0-pdf-0",
    retryDelayMs: 0,
    ...overrides,
  };
}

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

describe("document failure retry and reuse", () => {
  test("never reuses failed document records as skipped", () => {
    const context = createBatchContext();

    context.downloadedDocumentsByKey.set("https://example.test/doc.pdf", {
      url: "https://example.test/doc.pdf",
      canonicalKey: "https://example.test/doc.pdf",
      kind: "pdf",
      filename: "",
      folderPath: ["Course"],
      status: "failed",
    });

    const lookup = tryReuseDownloadedDocument(
      "https://example.test/doc.pdf",
      "pdf",
      undefined,
      context,
    );

    expect(lookup.reused).toBe(false);
    expect(context.topicArtifacts).toHaveLength(0);
  });

  test("marks failed document resources at 0% instead of 5%", () => {
    const onResourceState = vi.fn();
    const context = createBatchContext({ onResourceState });

    settleDocumentResource(context, "failed");

    expect(onResourceState).toHaveBeenCalledWith(
      "topic-0-pdf-0",
      "failed",
      0,
      undefined,
    );

    expect(context.activeResourceId).toBeNull();
  });

  test("returns saved location detail when reusing a previously downloaded document", () => {
    const sameFolderContext = createBatchContext({
      currentFolderPath: ["(Track) Course", "1. Intro"],
    });

    sameFolderContext.downloadedDocumentsByKey.set(
      "https://example.test/doc.pdf",
      {
        url: "https://example.test/doc.pdf",
        canonicalKey: "https://example.test/doc.pdf",
        kind: "pdf",
        filename: "1.1 Guide.pdf",
        folderPath: ["(Track) Course", "1. Intro"],
        status: "downloaded",
      },
    );

    expect(
      tryReuseDownloadedDocument(
        "https://example.test/doc.pdf",
        "pdf",
        undefined,
        sameFolderContext,
      ),
    ).toMatchObject({
      reused: true,
      detail: "Already saved as 1.1 Guide.pdf",
    });

    const otherSectionContext = createBatchContext({
      currentFolderPath: ["(Track) Course", "2. Core"],
    });

    otherSectionContext.downloadedDocumentsByKey.set(
      "https://example.test/doc.pdf",
      {
        url: "https://example.test/doc.pdf",
        canonicalKey: "https://example.test/doc.pdf",
        kind: "pdf",
        filename: "1.1 Guide.pdf",
        folderPath: ["(Track) Course", "1. Intro"],
        status: "downloaded",
      },
    );

    expect(
      tryReuseDownloadedDocument(
        "https://example.test/doc.pdf",
        "pdf",
        undefined,
        otherSectionContext,
      ),
    ).toMatchObject({
      reused: true,
      detail: "Already saved in 1. Intro · 1.1 Guide.pdf",
    });
  });

  test("retries persistent failures three times and reports the retry count", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});

    try {
      const recoveredContext = createBatchContext();
      const attempt = { count: 0 };

      const recovered = await runOptionalDocumentStep(
        "guide.pdf",
        recoveredContext,
        async () => {
          attempt.count += 1;

          if (attempt.count === 1) {
            throw new Error("HTTP 502 Bad Gateway");
          }
        },
      );

      expect(recovered).toBe(1);
      expect(attempt.count).toBe(2);
      expect(recoveredContext.warnings).toHaveLength(0);

      const onDocumentFailed = vi.fn();
      const failedContext = createBatchContext({ onDocumentFailed });

      const persistentTask = vi.fn(async () => {
        throw new Error("Network reset");
      });

      const failed = await runOptionalDocumentStep(
        "broken.pdf",
        failedContext,
        persistentTask,
      );

      expect(failed).toBe(0);
      expect(persistentTask).toHaveBeenCalledTimes(4);

      expect(failedContext.onResourceState).toHaveBeenCalledWith(
        "topic-0-pdf-0",
        "failed",
        0,
        "Failed after 3 retries · Network reset",
      );

      expect(onDocumentFailed).toHaveBeenCalledWith("broken.pdf");
      expect(failedContext.warnings).toEqual(["broken.pdf"]);
    } finally {
      log.mockRestore();
    }
  });
});
