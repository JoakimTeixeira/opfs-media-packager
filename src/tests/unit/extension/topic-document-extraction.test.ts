// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createTopicFileDomService } from "../../../content/topic-file-dom.ts";
import { createTopicDocumentDomService } from "../../../content/topic-document-dom.ts";

const isOutsideTopicBody = (element: Element, boundary: Element | null) =>
  Boolean(boundary && (element === boundary || boundary.contains(element)));

function createServices(markup: string) {
  document.body.innerHTML = `<main>${markup}<div data-comments>
    <a download href="https://files.example/comment.pdf">Comment</a>
    <img src="https://files.example/comment.png">
    <video src="https://files.example/comment.mp4"></video>
  </div></main>`;

  const root = document.querySelector("main");

  if (!root) {
    throw new Error("Missing topic root");
  }

  const boundary = root.querySelector("[data-comments]");
  const fileService = createTopicFileDomService({ isOutsideTopicBody });

  const documentService = createTopicDocumentDomService({
    fileService,
    activeTopicDialogRoot: () => null,
    activeTopicRoot: () => root,
    currentPageHeading: () => "Introduction",
    findTopicCommentsBoundary: () => boundary,
    isOutsideTopicBody,
    pageUrl: () => location.href,
  });

  return { root, boundary, fileService, documentService };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("topic document extraction", () => {
  it("collects attachments and images while excluding comments and player thumbnails", () => {
    const { root, boundary, fileService } = createServices(`
      <a href="https://files.example/guide.pdf" download="Guide.pdf">Guide</a>
      <a href="https://files.example/guide.pdf" download>Duplicate</a>
      <img src="https://files.example/diagram.png" alt="Architecture" title="Architecture.png">
      <div class="node-embed"><img src="https://files.example/player.png"></div>
      <a href="javascript:alert(1)">Unsafe</a>`);

    expect(fileService.collectDomDownloadAttachments(root, boundary)).toEqual([
      { url: "https://files.example/guide.pdf", filename: "Guide.pdf" },
    ]);

    expect(fileService.collectDomTopicImages(root, boundary)).toEqual([
      {
        url: "https://files.example/diagram.png",
        alt: "Architecture",
        filename: "Architecture.png",
      },
    ]);

    expect(
      fileService.filenameFromUrlPath("https://files.example/My%20guide.pdf"),
    ).toBe("My guide.pdf");

    expect(fileService.resolveDomElementUrl("#fragment")).toBe("");
  });

  it("extracts file cards, action text attachments, and links into companion documents", () => {
    const { documentService } = createServices(`<article class="ProseMirror">
      <p>Lesson notes</p>
      <div data-testid="editor-content-blocks-file-card"><img src="https://files.example/guide.pdf"><span>Guide.pdf</span></div>
      <action-text-attachment url="https://files.example/reference.pdf" filename="Reference.pdf" content-type="application/pdf"></action-text-attachment>
      <a href="https://files.example/worksheet.pdf">Worksheet.pdf</a>
    </article>`);

    const documents = documentService.extractTopicCompanionDocumentsFromDom();

    expect(documents?.pdfs.map((asset) => asset.url)).toEqual(
      expect.arrayContaining([
        "https://files.example/guide.pdf",
        "https://files.example/reference.pdf",
        "https://files.example/worksheet.pdf",
      ]),
    );

    expect(documents?.pdfs.some((asset) => asset.url.includes("comment"))).toBe(
      false,
    );
  });

  it("excludes direct videos inside comments", () => {
    const { documentService } = createServices(
      '<article class="ProseMirror"><video src="https://files.example/lesson.mp4"></video></article>',
    );

    expect(documentService.collectDomDirectVideoUrl()).toBe(
      "https://files.example/lesson.mp4",
    );
  });

  it("returns no documents for an empty page", () => {
    const { documentService } = createServices("");

    expect(documentService.collectDomDirectVideoUrl()).toBe("");
    expect(documentService.extractTopicCompanionDocumentsFromDom()).toBeNull();
  });

  it("extracts quiz questions and embedded videos", () => {
    const root = document.createElement("main");

    root.innerHTML = `<article class="ProseMirror">
      <p>Lesson notes</p>
      <div role="radiogroup" aria-label="Which option is valid?"><label>First</label><label>Second</label></div>
      <p id="question">Which number is even?</p>
      <div role="radiogroup" aria-labelledby="question"><label>Two</label><label>Three</label></div>
      <div role="radiogroup"><h3>Choose a color</h3><span role="radio">Blue</span></div>
      <iframe src="https://www.youtube.com/embed/abcdefghijk" title="Lesson video"></iframe>
      <iframe src="https://excalidraw.com/#room=example" title="Diagram"></iframe>
      <iframe src="https://deck.example/presentation?slide=1" title="Slides"></iframe>
    </article>`;

    const includeAllTopicElements = () => false;

    const service = createTopicDocumentDomService({
      fileService: createTopicFileDomService({
        isOutsideTopicBody: includeAllTopicElements,
      }),
      activeTopicDialogRoot: () => root,
      activeTopicRoot: () => root,
      currentPageHeading: () => "Introduction",
      findTopicCommentsBoundary: () => null,
      isOutsideTopicBody,
      pageUrl: () => location.href,
    });

    const documents = service.extractTopicCompanionDocumentsFromDom();

    expect(documents?.markdown).toContain("Which option is valid?");
    expect(documents?.markdown).toContain("Which number is even?");
    expect(documents?.markdown).toContain("Choose a color");
    expect(documents?.markdown).toContain("youtube.com");
    expect(documents?.diagrams).toHaveLength(1);
    expect(documents?.slides).toHaveLength(1);
  });

  it("finds direct video sources and excludes sources after the comments boundary", () => {
    const { documentService, root } = createServices(
      '<video><source src="https://media.example/lesson.mp4"></video>',
    );

    expect(documentService.collectDomDirectVideoUrl()).toBe(
      "https://media.example/lesson.mp4",
    );

    root.querySelector("video")?.remove();
    expect(documentService.collectDomDirectVideoUrl()).toBe("");
  });
});
