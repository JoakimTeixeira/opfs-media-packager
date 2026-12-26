// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from "vitest";
import { createTopicDocumentDomService } from "../../../content/topic-document-dom.ts";
import { createTopicFileDomService } from "../../../content/topic-file-dom.ts";
import {
  findTopicCommentsBoundary,
  isOutsideTopicBody,
} from "../../../content/topic-body-boundary.ts";

function extractDocuments(pageUrl: string) {
  const root = document.querySelector("main");

  if (!root) {
    throw new Error("Missing Track page root.");
  }

  const service = createTopicDocumentDomService({
    fileService: createTopicFileDomService({ isOutsideTopicBody }),
    activeTopicDialogRoot: () => null,
    activeTopicRoot: () => root,
    currentPageHeading: () => "Support channels",
    findTopicCommentsBoundary,
    isOutsideTopicBody,
    pageUrl: () => pageUrl,
  });

  return service.extractTopicCompanionDocumentsFromDom();
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Track Topic body extraction", () => {
  test("creates Markdown from an API Track Topic body rendered without an editor", () => {
    document.body.innerHTML = `
      <main>
        <aside><h2 class="MuiTypography-h5">Sidebar</h2><p class="MuiTypography-body1">Navigation</p></aside>
        <div><h2 class="MuiTypography-h5">Support channels</h2>
          <p class="MuiTypography-body1">Contact the support team.<br>Available on weekdays.</p>
        </div>
      </main>`;

    const documents = extractDocuments(
      "https://academy.example.test/courses/track/1/2/3/conteudos?capitulo=3&conteudo=4",
    );

    expect(documents?.markdown).toContain("Contact the support team.");
    expect(documents?.markdown).toContain("Available on weekdays.");
    expect(documents?.markdown).not.toContain("Navigation");
  });

  test("keeps the existing rich-text editor as the sidebar Track Topic body", () => {
    document.body.innerHTML = `
      <main>
        <div><h2 class="MuiTypography-h5">Unrelated heading</h2><p class="MuiTypography-body1">Unrelated text</p></div>
        <article class="ProseMirror"><p>Topic notes from the editor.</p></article>
      </main>`;

    const documents = extractDocuments(
      "https://community.example.test/c/track/sections/one/lessons/two",
    );

    expect(documents?.markdown).toContain("Topic notes from the editor.");
    expect(documents?.markdown).not.toContain("Unrelated text");
  });

  test("does not treat unrelated Material UI text as a sidebar Topic body", () => {
    document.body.innerHTML = `
      <main><div><h2 class="MuiTypography-h5">Navigation</h2>
        <p class="MuiTypography-body1">Unrelated text</p></div></main>`;

    expect(
      extractDocuments(
        "https://community.example.test/c/track/sections/one/lessons/two",
      ),
    ).toBeNull();
  });
});
