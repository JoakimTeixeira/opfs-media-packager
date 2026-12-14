// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import {
  outlineTopic,
  topicTitle,
  topicUrl,
} from "../../../content/topic-outline-dom.ts";

describe("page topic outline extraction", () => {
  test("should point to the selected chapter and lesson in course routes", () => {
    const chapter = document.createElement("section");

    chapter.id = "chapter-2";
    const item = document.createElement("div");

    item.id = "list-content-99";
    chapter.append(item);

    const currentUrl = new URL(
      "https://academy.example.test/courses/course-a/1/conteudos?capitulo=1",
    );

    expect(topicUrl(item, currentUrl)).toBe(
      "https://academy.example.test/courses/course-a/2/conteudos?capitulo=2&conteudo=99",
    );

    expect(
      outlineTopic(item, currentUrl, "2.1 Request validation", [
        "Course",
        "2. Security",
      ]),
    ).toEqual({
      id: "99",
      url: "https://academy.example.test/courses/course-a/2/conteudos?capitulo=2&conteudo=99",
      fileTitle: "2.1 Request validation",
      folderPath: ["Course", "2. Security"],
    });
  });

  test("should exclude duration labels when choosing a lesson title", () => {
    const item = document.createElement("a");

    item.href =
      "https://academy.example.test/c/course-a/sections/one/lessons/intro";

    item.innerHTML =
      "<span>00:42</span><span>Request validation</span><span>Lesson</span>";

    expect(topicTitle(item)).toBe("Request validation");
  });
});
