// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import {
  ancestorChainWithin,
  chapterTitle,
  elementTextLines,
  fallbackSectionTitle,
  isSectionHeadingText,
  outlineTopic,
  serializedSidebarTopicUrls,
  sidebarSectionTitle,
  topicTitle,
  topicUrl,
  tryParseUrl,
} from "../../../content/topic-outline-dom.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("topic outline DOM", () => {
  it("extracts visible titles and section headings from sidebar cards", () => {
    document.body.innerHTML = `
      <aside>
      <div><div><h2>Foundations</h2><span>3 lessons</span></div><button><span>Lesson</span><span>04:20</span><span>Getting started</span>
      <span hidden>Hidden title</span><span aria-hidden="true">Decoration</span></button></div></aside>
    `;

    const button = document.querySelector("button")!;
    const aside = document.querySelector("aside")!;

    expect(elementTextLines(button)).toEqual([
      "Lesson",
      "04:20",
      "Getting started",
    ]);

    expect(topicTitle(button)).toBe("Getting started");
    expect(sidebarSectionTitle(button)).toBe("Foundations");
    expect(ancestorChainWithin(button, aside)).toHaveLength(1);

    expect(
      ancestorChainWithin(button, document.createElement("section")),
    ).toEqual([]);
  });

  it("builds chapter URLs and rejects items without usable identifiers", () => {
    document.body.innerHTML = `
      <section id="chapter-2"><h2>Chapter two</h2><div id="list-content-34">Topic</div></section>
      <a href="https://course.example/lesson"><span id="linked">Linked</span></a>
    `;

    const item = document.querySelector("#list-content-34")!;

    const current = new URL(
      "https://course.example/curso/1/conteudos?capitulo=1",
    );

    expect(chapterTitle(document.querySelector("section")!)).toBe(
      "Chapter two",
    );

    expect(topicUrl(item, current)).toBe(
      "https://course.example/curso/2/conteudos?capitulo=2&conteudo=34",
    );

    expect(outlineTopic(item, current, "1.1 Topic", ["Course"])).toMatchObject({
      id: "34",
    });

    expect(topicUrl(document.querySelector("#linked")!, current)).toBe(
      "https://course.example/lesson",
    );

    expect(
      outlineTopic(document.querySelector("#linked")!, current, "Linked", []),
    ).toBeNull();

    expect(fallbackSectionTitle(document.createElement("div"))).toBe("Topics");
    expect(tryParseUrl("http://[")).toBeNull();
  });

  it("recovers serialized topic links and excludes status labels as headings", () => {
    document.body.innerHTML = `<script type="application/json">{"lesson_id":"second","path":"/c/course/sections/one/lessons/third"}</script>`;

    const current = new URL(
      "https://course.example/c/course/sections/one/lessons/first",
    );

    expect(serializedSidebarTopicUrls(current)).toEqual(
      expect.arrayContaining([
        "https://course.example/c/course/sections/one/lessons/second",
        "https://course.example/c/course/sections/one/lessons/third",
      ]),
    );

    expect(isSectionHeadingText("3 lessons")).toBe(false);
    expect(isSectionHeadingText("Completed")).toBe(false);
    expect(isSectionHeadingText("Locked lesson")).toBe(false);
    expect(isSectionHeadingText("Foundations")).toBe(true);
  });
});
