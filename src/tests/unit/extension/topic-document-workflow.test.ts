import { describe, expect, it, vi } from "vitest";
import { createTopicDocumentDownloadService } from "../../../app/topic-document-download.ts";
import { createCompletedDocumentSeeding } from "../../../app/completed-document-seeding.ts";
import { emptyTopicCompanionDocuments } from "../../../lib/materials/topic-assets.ts";

const documents = {
  ...emptyTopicCompanionDocuments(),
  markdown: "# Introduction\n\nLesson notes",
  pdfs: [
    {
      kind: "pdf" as const,
      url: "https://files.example/guide.pdf",
      filename: "guide.pdf",
    },
  ],
  diagrams: [
    {
      kind: "diagram" as const,
      url: "https://excalidraw.com/#room=example",
      title: "Diagram",
    },
  ],
  slides: [
    {
      kind: "slides" as const,
      url: "https://deck.example/presentation?slide=1",
      title: "Slides",
    },
  ],
};

describe("topic document downloads", () => {
  function createDownloads() {
    const dependencies = {
      downloadFiles: vi.fn(async (files: readonly unknown[]) => files.length),
      downloadLinks: vi.fn(async (links: readonly unknown[]) => links.length),
      downloadNotes: vi.fn(async () => 0),
      collectDocumentSourceUrls: () => [],
      saveBrowserDownload: vi.fn(async () => "saved.md"),
      isAlreadyDownloadedFile: vi.fn(() => false),
      setWarningMessage: vi.fn(),
    };

    return {
      ...dependencies,
      service: createTopicDocumentDownloadService(dependencies),
    };
  }

  it("downloads attachments before annotated page notes", async () => {
    const downloads = createDownloads();
    const progress = vi.fn();

    const count = await downloads.service.downloadTopicCompanionDocuments(
      "Introduction",
      documents,
      new AbortController().signal,
      {
        onResourceState: progress,
        savedVideos: [
          {
            sourceUrl: "https://media.example/video.mp4",
            filename: "video.mp4",
          },
        ],
      },
    );

    expect(count).toBe(4);
    expect(downloads.downloadFiles).toHaveBeenCalledTimes(3);
    expect(downloads.downloadLinks).toHaveBeenCalledTimes(2);

    expect(downloads.saveBrowserDownload).toHaveBeenCalledWith(
      expect.stringContaining("Lesson notes"),
      expect.stringMatching(/\.md$/u),
      "text/markdown;charset=utf-8",
    );

    expect(progress).toHaveBeenCalled();
  });

  it("skips existing notes and handles empty document sets", async () => {
    const downloads = createDownloads();

    downloads.isAlreadyDownloadedFile.mockReturnValue(true);
    const signal = new AbortController().signal;

    expect(
      await downloads.service.downloadTopicCompanionDocuments(
        "Introduction",
        undefined,
        signal,
      ),
    ).toBe(0);

    expect(
      await downloads.service.downloadTopicCompanionDocuments(
        "Introduction",
        { ...emptyTopicCompanionDocuments(), markdown: "Notes" },
        signal,
      ),
    ).toBe(0);

    expect(downloads.saveBrowserDownload).not.toHaveBeenCalled();
  });

  it("reports unavailable documents while continuing the batch", async () => {
    const downloads = createDownloads();

    const service = createTopicDocumentDownloadService({
      ...downloads,
      downloadFiles: async (_files, context) => {
        context.warnings.push("Unavailable");

        return 0;
      },
    });

    await service.downloadTopicCompanionDocuments(
      "Introduction",
      documents,
      new AbortController().signal,
    );

    expect(downloads.setWarningMessage).toHaveBeenCalledWith(
      expect.stringContaining("Unavailable"),
    );
  });
});

describe("completed document seeding", () => {
  it("restores records for completed topics only and preserves folder paths", () => {
    const existingDocumentFilenameOnDisk = vi.fn(() => "guide.pdf");
    const isAlreadyDownloadedFile = vi.fn(() => true);

    const service = createCompletedDocumentSeeding({
      downloadSubfolder: () => "Downloads",
      existingDocumentFilenameOnDisk,
      resolvedBatchAssetName: (_title, name, extension) =>
        `${name}.${extension}`,
      collectDocumentSourceUrls: () => [],
      isAlreadyDownloadedFile,
    });

    const records = new Map();

    service.seedCompletedTrackDocuments(
      [
        {
          topicIndex: 1,
          title: "Introduction",
          folderPath: ["Course"],
          documents,
        },
        { topicIndex: 2, title: "Practice", documents },
      ],
      new Set([1]),
      records,
    );

    expect(existingDocumentFilenameOnDisk).toHaveBeenCalledOnce();
    expect(records.size).toBe(3);

    expect(
      [...records.values()].every(
        (record) => record.folderPath[0] === "Course",
      ),
    ).toBe(true);

    expect(isAlreadyDownloadedFile).toHaveBeenCalledTimes(2);
  });
});
