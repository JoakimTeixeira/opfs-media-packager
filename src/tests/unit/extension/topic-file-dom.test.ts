// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createTopicFileDomService } from "../../../content/topic-file-dom.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

function createService() {
  return createTopicFileDomService({
    isOutsideTopicBody: (element) => Boolean(element.closest("[data-outside]")),
  });
}

describe("topic file extraction", () => {
  it("extracts file cards and legacy previews without duplicating previews", () => {
    document.body.innerHTML = `
      <div data-testid="editor-content-blocks-file-card"><img src="https://files.example/notes.pdf"><span>Course notes.pdf</span></div>
      <div data-testid="editor-content-blocks-file-card"><img src="https://files.example/figure.png"><span>Figure.png</span></div>
      <div data-testid="editor-content-blocks-file-card"><img src="https://files.example/notes.pdf"></div>
      <div><div><img alt="File preview" src="https://files.example/guide.pdf"></div><span>Guide.pdf</span></div>
      <div data-outside><div data-testid="editor-content-blocks-file-card"><img src="https://files.example/private.pdf"></div></div>
      <div data-testid="editor-content-blocks-file-card"><img src="data:image/png;base64,abc"></div>
    `;

    const images: { url: string; filename?: string }[] = [];
    const links: { url: string; text?: string }[] = [];

    createService().collectDomTopicFileCards(
      document.body,
      null,
      images,
      links,
    );

    expect(images).toEqual([
      { url: "https://files.example/figure.png", filename: "Figure.png" },
    ]);

    expect(links).toEqual([
      { url: "https://files.example/notes.pdf", text: "Course notes.pdf" },
      { url: "https://files.example/guide.pdf", text: "Guide.pdf" },
    ]);
  });

  it("filters unsafe and out-of-body assets while preserving names and download links", () => {
    document.body.innerHTML = `
      <img src="https://files.example/image.png" alt="Diagram" title="Diagram.png">
      <action-text-attachment filename="Attachment.png"><img data-src="https://files.example/attachment.png"></action-text-attachment>
      <img class="ProseMirror-separator" src="https://files.example/separator.png">
      <div class="node-embed"><img src="https://files.example/embed.png"></div>
      <img alt="File preview" src="https://files.example/preview.png">
      <img src="javascript:alert(1)">
      <div data-outside><img src="https://files.example/private.png"><a download href="/private.pdf">Private</a></div>
      <a download="Named.pdf" href="https://files.example/notes.pdf">Notes</a>
      <a download href="https://files.example/notes.pdf">Duplicate</a>
      <a download href="https://files.example/other.pdf"><span class="truncate">Other.pdf</span></a>
      <a href="javascript:alert(1)">Unsafe</a>
    `;

    const service = createService();
    const images = service.collectDomTopicImages(document.body, null);
    const links: { url: string; text?: string }[] = [];

    service.collectDomTopicAnchors(document.body, null, links);

    expect(images).toEqual([
      {
        url: "https://files.example/image.png",
        alt: "Diagram",
        filename: "Diagram.png",
      },
      {
        url: "https://files.example/attachment.png",
        filename: "Attachment.png",
      },
    ]);

    expect(service.collectDomDownloadAttachments(document.body, null)).toEqual([
      { url: "https://files.example/notes.pdf", filename: "Named.pdf" },
      { url: "https://files.example/other.pdf", filename: "Other.pdf" },
    ]);

    expect(links.map((link) => link.text)).toEqual([
      "Notes",
      "Duplicate",
      "Other.pdf",
    ]);
  });

  it("recognizes PDF attachments by MIME type, URL or filename", () => {
    document.body.innerHTML = `
      <action-text-attachment url="https://files.example/download" content-type="application/pdf" filename="Manual"></action-text-attachment>
      <action-text-attachment url="https://files.example/guide.pdf?download=1"></action-text-attachment>
      <action-text-attachment url="https://files.example/asset" filename="Reference.pdf"></action-text-attachment>
      <action-text-attachment url="https://files.example/video.mp4" content-type="video/mp4"></action-text-attachment>
      <action-text-attachment url="blob:invalid" filename="Invalid.pdf"></action-text-attachment>
      <div data-outside><action-text-attachment url="https://files.example/private.pdf"></action-text-attachment></div>
    `;

    const links: { url: string; text?: string }[] = [];

    createService().collectDomActionTextAttachments(document.body, null, links);

    expect(links).toEqual([
      { url: "https://files.example/download", text: "Manual" },
      { url: "https://files.example/guide.pdf?download=1", text: "guide.pdf" },
      { url: "https://files.example/asset", text: "Reference.pdf" },
    ]);
  });

  it("rejects unsafe URLs and tolerates malformed encoded filenames", () => {
    const service = createService();

    for (const url of [
      "",
      "#fragment",
      "blob:temporary",
      "data:text/plain,test",
      "ftp://files.example/file",
    ]) {
      expect(service.resolveDomElementUrl(url)).toBe("");
    }

    expect(service.filenameFromUrlPath("http://[")).toBe("");

    expect(service.filenameFromUrlPath("https://files.example/%E0%A4%A")).toBe(
      "%E0%A4%A",
    );

    expect(
      service.filenameFromUrlPath("https://files.example/course%20notes.pdf"),
    ).toBe("course notes.pdf");
  });
});
