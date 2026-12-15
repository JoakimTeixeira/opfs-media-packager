// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import { findLinkedVideoInRoot } from "../../../content/linked-video-page.ts";

const dependencies = {
  actionButtonPattern: /^(?:continue|next|play|pause)$/i,
  cleanText: (value: string) => value.replace(/\s+/g, " ").trim(),
  elementTextLines: (element: Element) => [element.textContent || ""],
  isOutsideTopicBody: (element: Element) =>
    Boolean(element.closest("[data-comments]")),
  scorePageLinkedVideoUrl: (url: string) => {
    if (url.includes("/lessons/")) {
      return 40;
    }

    if (url.includes("player.example.test")) {
      return 50;
    }

    return 0;
  },
};

describe("linked video discovery in a topic body", () => {
  test("should prefer a playable embedded video address", () => {
    const root = document.createElement("main");

    root.innerHTML =
      '<iframe src="https://player.example.test/video/42"></iframe>';

    expect(
      findLinkedVideoInRoot(root, null, location.href, dependencies),
    ).toEqual({ ok: true, url: "https://player.example.test/video/42" });
  });

  test("should select the most relevant lesson link and preserve its title", () => {
    const root = document.createElement("main");

    root.innerHTML = [
      '<a href="/c/course-a/sections/one/lessons/intro">Watch the lesson</a>',
      '<a href="/c/course-a/sections/one/lessons/next">Next topic</a>',
    ].join("");

    expect(
      findLinkedVideoInRoot(
        root,
        null,
        "https://academy.example.test/",
        dependencies,
      ),
    ).toEqual({
      ok: true,
      url: "https://academy.example.test/c/course-a/sections/one/lessons/intro",
      title: "Watch the lesson",
    });
  });

  test("should skip comment links and open an internal video button", () => {
    const root = document.createElement("main");

    root.innerHTML = [
      '<div data-comments><a href="/c/course-a/sections/one/lessons/comment">Watch lesson</a></div>',
      "<button>Watch lesson</button>",
    ].join("");

    const button = root.querySelector("button");
    const click = vi.spyOn(button as HTMLButtonElement, "click");

    expect(
      findLinkedVideoInRoot(
        root,
        root.querySelector("[data-comments]"),
        location.href,
        dependencies,
      ),
    ).toEqual({ ok: true, clicked: true, title: "Watch lesson" });

    expect(click).toHaveBeenCalledOnce();
  });
});
