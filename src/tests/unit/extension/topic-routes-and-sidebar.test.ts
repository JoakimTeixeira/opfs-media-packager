// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createTopicRouteResolver } from "../../../page-track-probe/topic-route-resolver.ts";
import { linkedTopicApiResult } from "../../../page-track-probe/linked-topic-api-result.ts";
import {
  isSidebarTopicElement,
  sidebarTopicButtons,
} from "../../../content/sidebar-topic-candidates.ts";
import type { ObservedState } from "../../../page-track-probe/types.ts";

afterEach(() => {
  history.replaceState(null, "", "/");
  document.body.innerHTML = "";
});

describe("topic route resolution", () => {
  it("resolves current, known and URL-based topics and rejects foreign page URLs", () => {
    history.replaceState(null, "", "/c/course/sections/2/lessons/10");

    const observedState: ObservedState = {
      apiTrackTemplate: null,
      genericTopicTemplate: null,
      spaceId: "42",
      publishedSpaceOutlineFingerprint: "",
      scannedDomProps: false,
      scannedPerformanceResources: false,
      defaultApiEndpointFailed: false,
    };

    const resolver = createTopicRouteResolver({
      observedState,
      lookupKnownTopic: (title: string) =>
        title === "Known" ? { id: "11" } : undefined,
    } as unknown as Parameters<typeof createTopicRouteResolver>[0]);

    const item = { id: "current-topic", title: "Current", url: location.href };

    expect(resolver.resolveTopicId(item, "10")).toBe("10");
    expect(resolver.resolveTopicId({ ...item, id: "12" }, "10")).toBe("12");

    expect(
      resolver.resolveTopicId({ ...item, id: "unknown", title: "Known" }, "10"),
    ).toBe("11");

    expect(
      resolver.resolveTopicId(
        {
          ...item,
          id: "unknown",
          url: `${location.origin}/c/course/sections/2/lessons/13`,
        },
        "10",
      ),
    ).toBe("13");

    expect(
      resolver.resolveCandidatePageUrl(
        { url: "https://other.example/lesson" },
        null,
        "13",
        "2",
      ),
    ).toBe("");

    expect(
      resolver.resolveCandidatePageUrl(
        { url: "" },
        /^\/c\/([^/]+)/u.exec(location.pathname),
        "13",
        "2",
      ),
    ).toContain("/lessons/13");

    expect(resolver.effectiveGenericTopicTemplate("13", "2")?.url).toContain(
      "/courses/42/sections/2/lessons/13",
    );

    expect(resolver.effectiveGenericTopicTemplate("invalid", "2")).toBeNull();
  });

  it("preserves observed templates when resolving generic requests", () => {
    const template = {
      url: "https://course.example/api",
      topicId: "1",
      sectionId: "2",
      headers: {},
      withCredentials: true,
    };

    const resolver = createTopicRouteResolver({
      observedState: { genericTopicTemplate: template } as ObservedState,
      lookupKnownTopic: () => undefined,
    });

    expect(resolver.effectiveGenericTopicTemplate("3", "4")).toBe(template);
  });
});

describe("linked topic results", () => {
  it("returns media and a cleaned title from a linked lesson", () => {
    const result = linkedTopicApiResult(
      new URL("https://course.example/lesson"),
      {
        rateLimited: false,
        payload: {
          lesson: {
            name: "Introduction",
            video_url: "https://media.example/video.mp4",
          },
        },
      },
    );

    expect(result.stream).toMatchObject({
      mediaUrl: "https://media.example/video.mp4",
      linkedTitle: "Introduction",
      sourceUrl: "https://course.example/lesson",
    });
  });

  it("preserves rate limits and ignores empty payloads", () => {
    const url = new URL("https://course.example/lesson");

    expect(
      linkedTopicApiResult(url, { rateLimited: true, payload: null }),
    ).toEqual({ stream: null, rateLimited: true });

    expect(
      linkedTopicApiResult(url, { rateLimited: false, payload: {} }),
    ).toEqual({ stream: null, rateLimited: false });
  });
});

describe("sidebar topic controls", () => {
  it("recognizes lesson rows and excludes header and section controls", () => {
    document.body.innerHTML = `<header><button>Introduction<br>Lesson</button></header>
      <aside><button id="lesson">Introduction<br>Lesson</button>
      <button id="section">Foundations<br>5 lessons</button>
      <button id="thumbnail"><img alt="">Practice<br>12:34</button>
      <button id="action">Download</button></aside>`;

    expect(sidebarTopicButtons().map((button) => button.id)).toEqual([
      "lesson",
      "thumbnail",
    ]);

    const header = document.querySelector("header button");

    if (!header) {
      throw new Error("Missing header button");
    }

    expect(isSidebarTopicElement(header)).toBe(false);
  });
});
