import { afterEach, describe, expect, it, vi } from "vitest";
import { createDocumentExportService } from "../../../app/document-export.ts";
import { createDocumentResourceDownloads } from "../../../app/document-resource-downloads.ts";
import type { DocumentBatchContext } from "../../../app/document-types.ts";

function createBatch() {
  const context: DocumentBatchContext = {
    topicTitle: "Introduction",
    topicOrder: 1,
    extraNoteOrdinals: [],
    ordinalBySource: new Map(),
    signal: new AbortController().signal,
    usedFilenames: new Set(),
    downloadedDocumentsByKey: new Map(),
    topicArtifacts: [],
    currentFolderPath: ["Course"],
    warnings: [],
    resourceIdFor: (kind, ordinal) => `${kind}-${ordinal}`,
    onResourceState: vi.fn(),
    activeResourceId: null,
    onStepDone: vi.fn(),
  };

  const saveBrowserDownload = vi.fn(
    async (_contents: string | Uint8Array, filename: string) => filename,
  );

  const isAlreadyDownloadedFile = vi.fn(() => false);
  const currentDownloadSubfolder = () => "Course";

  const documentExport = createDocumentExportService({
    currentDownloadSubfolder,
    existingDownloads: () => null,
    isAlreadyDownloadedFile,
  });

  const downloads = createDocumentResourceDownloads({
    documentExport: {
      ...documentExport,
      exportLinkPayload: vi.fn(async () => ({
        contents: "<svg/>",
        extension: "svg",
        mime: "image/svg+xml",
      })),
    },
    saveBrowserDownload,
    isAlreadyDownloadedFile,
    currentDownloadSubfolder,
  });

  return { context, downloads, saveBrowserDownload, isAlreadyDownloadedFile };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("companion resource downloads", () => {
  it("reports diagram retries at zero and continues to the next diagram", async () => {
    const { context, saveBrowserDownload, isAlreadyDownloadedFile } =
      createBatch();

    const documentExport = createDocumentExportService({
      currentDownloadSubfolder: () => "Course",
      existingDownloads: () => null,
      isAlreadyDownloadedFile,
    });

    const exportLinkPayload = vi.fn(
      async (link: { readonly title: string }) => {
        if (link.title === "Unavailable") {
          throw new Error("Diagram export timed out.");
        }

        return { contents: "<svg/>", extension: "svg", mime: "image/svg+xml" };
      },
    );

    const downloads = createDocumentResourceDownloads({
      documentExport: { ...documentExport, exportLinkPayload },
      saveBrowserDownload,
      isAlreadyDownloadedFile,
      currentDownloadSubfolder: () => "Course",
    });

    const result = await downloads.downloadDocumentLinks(
      [
        {
          kind: "diagram",
          title: "Unavailable",
          url: "https://excalidraw.com/#json=first,key",
        },
        {
          kind: "diagram",
          title: "Available",
          url: "https://excalidraw.com/#json=second,key",
        },
      ],
      { ...context, retryDelayMs: 0 },
    );

    expect(result).toBe(1);
    expect(exportLinkPayload).toHaveBeenCalledTimes(5);

    expect(context.onResourceState).toHaveBeenCalledWith(
      "diagram-0",
      "failed",
      0,
      "Failed after 3 retries · Diagram export timed out.",
    );

    expect(context.onResourceState).toHaveBeenCalledWith(
      "diagram-1",
      "downloading",
      0,
    );

    expect(saveBrowserDownload).toHaveBeenCalledOnce();
  });

  it("saves a PDF once and reuses the saved artifact for duplicate URLs", async () => {
    const fetch = vi.fn(
      async () =>
        new Response("%PDF-1.7\ncontent", {
          headers: { "content-type": "application/pdf" },
        }),
    );

    vi.stubGlobal("fetch", fetch);
    const { context, downloads, saveBrowserDownload } = createBatch();

    const asset = {
      kind: "pdf" as const,
      filename: "Handout.pdf",
      url: "https://files.example/handout.pdf",
    };

    expect(
      await downloads.downloadDocumentFiles([asset, asset], context, "pdf"),
    ).toBe(1);

    expect(fetch).toHaveBeenCalledOnce();
    expect(saveBrowserDownload).toHaveBeenCalledOnce();
    expect(context.topicArtifacts).toHaveLength(2);

    expect(context.topicArtifacts[1]).toMatchObject({
      alreadyDownloaded: true,
    });

    expect(context.onResourceState).toHaveBeenCalledWith(
      "pdf-1",
      "reused",
      100,
      expect.stringContaining("Already saved as "),
    );

    expect(context.activeResourceId).toBeNull();
  });

  it("records failed files and continues to the next resource", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Not found", { status: 404 })),
    );

    const { context, downloads, saveBrowserDownload } = createBatch();

    const assets = [
      {
        kind: "pdf" as const,
        filename: "One.pdf",
        url: "https://files.example/one.pdf",
      },
      {
        kind: "pdf" as const,
        filename: "Two.pdf",
        url: "https://files.example/two.pdf",
      },
    ];

    expect(await downloads.downloadDocumentFiles(assets, context, "pdf")).toBe(
      0,
    );

    expect(context.warnings).toEqual(["One.pdf", "Two.pdf"]);

    expect(
      [...context.downloadedDocumentsByKey.values()].every(
        (record) => record.status === "failed",
      ),
    ).toBe(true);

    expect(saveBrowserDownload).not.toHaveBeenCalled();
  });

  it("exports diagrams once and reuses identical content under different titles", async () => {
    const { context, downloads, saveBrowserDownload, isAlreadyDownloadedFile } =
      createBatch();

    const link = {
      kind: "diagram" as const,
      title: "Flow",
      url: "https://diagram.example/flow",
    };

    expect(
      await downloads.downloadDocumentLinks(
        [
          link,
          link,
          {
            ...link,
            title: "Different title",
            url: "https://diagram.example/other",
          },
        ],
        context,
      ),
    ).toBe(1);

    expect(context.topicArtifacts).toHaveLength(3);

    expect(context.onResourceState).toHaveBeenCalledWith(
      "diagram-2",
      "reused",
      100,
      expect.stringContaining("Already saved as"),
    );

    expect(saveBrowserDownload).toHaveBeenCalledWith(
      "<svg/>",
      expect.stringMatching(/\.svg$/),
      "image/svg+xml",
    );

    isAlreadyDownloadedFile.mockReturnValue(true);

    expect(
      await downloads.downloadDocumentLinks(
        [{ ...link, url: "https://diagram.example/other", title: "Other" }],
        context,
      ),
    ).toBe(0);
  });

  it("completes files already present in the download folder", async () => {
    const { context, downloads, saveBrowserDownload, isAlreadyDownloadedFile } =
      createBatch();

    isAlreadyDownloadedFile.mockReturnValue(true);

    await downloads.downloadDocumentNotes(
      [
        {
          title: "A long note title ".repeat(15),
          markdown: "# Notes\n\nContent",
        },
      ],
      context,
      [],
    );

    expect(saveBrowserDownload).not.toHaveBeenCalled();

    expect(context.onResourceState).toHaveBeenCalledWith(
      "markdown-1",
      "completed",
      100,
      "Already present on disk",
    );
  });

  it("saves identical Markdown under different titles only once", async () => {
    const { context, downloads, saveBrowserDownload } = createBatch();

    await downloads.downloadDocumentNotes(
      [
        { title: "First title", markdown: "# Notes\n\nContent" },
        { title: "Second title", markdown: "# Notes\n\nContent" },
      ],
      context,
      [],
    );

    expect(saveBrowserDownload).toHaveBeenCalledOnce();

    expect(context.onResourceState).toHaveBeenCalledWith(
      "markdown-2",
      "completed",
      100,
      "Content already saved",
    );
  });

  it("cleans notes, skips empty notes and reuses duplicate note URLs", async () => {
    const { context, downloads, saveBrowserDownload } = createBatch();

    const note = {
      title: "Notes",
      markdown: "# Notes\n\nUseful content",
      sourceUrl: "https://training.example/notes",
    };

    expect(
      await downloads.downloadDocumentNotes(
        [note, note, { title: "Empty", markdown: "  " }],
        context,
        [],
      ),
    ).toBe(1);

    expect(saveBrowserDownload).toHaveBeenCalledOnce();

    expect(saveBrowserDownload).toHaveBeenCalledWith(
      expect.stringContaining("Useful content"),
      expect.stringMatching(/\.md$/),
      "text/markdown;charset=utf-8",
    );

    expect(context.topicArtifacts).toHaveLength(2);

    expect(context.onResourceState).toHaveBeenCalledWith(
      "markdown-2",
      "reused",
      100,
      expect.stringContaining("Already saved as "),
    );
  });

  it("propagates cancellation before downloading any resources", async () => {
    const { context, downloads, saveBrowserDownload } = createBatch();
    const controller = new AbortController();

    controller.abort();
    const cancelled = { ...context, signal: controller.signal };

    await expect(
      downloads.downloadDocumentNotes(
        [{ title: "Notes", markdown: "Text" }],
        cancelled,
        [],
      ),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(saveBrowserDownload).not.toHaveBeenCalled();
  });
});
