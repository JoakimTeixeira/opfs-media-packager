// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { createTopicDocumentDomService } from "../../../content/topic-document-dom.ts";
import { createTopicFileDomService } from "../../../content/topic-file-dom.ts";

const isOutsideTopicBody = (element: Element, boundary: Element | null) =>
  Boolean(boundary && (boundary === element || boundary.contains(element)));

function createDocumentDomService(root: Element) {
  const fileService = createTopicFileDomService({ isOutsideTopicBody });

  return createTopicDocumentDomService({
    fileService,
    activeTopicDialogRoot: () => null,
    activeTopicRoot: () => root,
    currentPageHeading: () => "Request validation",
    findTopicCommentsBoundary: () => root.querySelector("[data-comments]"),
    isOutsideTopicBody,
    pageUrl: () =>
      "https://academy.example.test/c/course-a/sections/one/lessons/intro",
  });
}

describe("topic document extraction from the page", () => {
  test("should collect safe downloadable attachments without comment links", () => {
    const root = document.createElement("main");

    root.innerHTML = [
      '<a href="https://materials.example.test/handout.pdf" download="handout.pdf">Download</a>',
      '<div data-comments><a href="https://materials.example.test/comment.pdf" download>Comment</a></div>',
      '<a href="javascript:alert(1)" download>Unsafe</a>',
    ].join("");

    const fileService = createTopicFileDomService({ isOutsideTopicBody });

    expect(
      fileService.collectDomDownloadAttachments(
        root,
        root.querySelector("[data-comments]"),
      ),
    ).toEqual([
      {
        url: "https://materials.example.test/handout.pdf",
        filename: "handout.pdf",
      },
    ]);
  });

  test("should ignore direct video elements inside the comments section", () => {
    const root = document.createElement("main");

    root.innerHTML = [
      '<video src="https://media.example.test/lesson.mp4"></video>',
      '<div data-comments><video src="https://media.example.test/comment.mp4"></video></div>',
    ].join("");

    expect(createDocumentDomService(root).collectDomDirectVideoUrl()).toBe(
      "https://media.example.test/lesson.mp4",
    );
  });
});
