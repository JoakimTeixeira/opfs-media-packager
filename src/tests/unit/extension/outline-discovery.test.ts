// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSidebarOutlineService } from "../../../content/sidebar-outline.ts";
import { createOverviewOutlineService } from "../../../content/overview-outline.ts";
import { createTrackOutlinePublisher } from "../../../content/track-outline-publisher.ts";
import { firstNonEmptyHeading } from "../../../content/page-roots.ts";

afterEach(() => {
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
  vi.useRealTimers();
});

describe("track outline discovery", () => {
  it("numbers sidebar topics by section and deduplicates links", () => {
    history.replaceState(null, "", "/c/course/sections/one/lessons/first");

    document.body.innerHTML = `<header>Course</header><aside>
      <section><h2>Foundations</h2>
        <a href="/c/course/sections/one/lessons/first">Introduction</a>
        <a href="/c/course/sections/one/lessons/second">Validation</a>
        <a href="/c/course/sections/one/lessons/first">Duplicate</a>
      </section>
      <section><h2>Advanced</h2><a href="/c/course/sections/two/lessons/third">Design</a></section>
    </aside>`;

    const sidebar = createSidebarOutlineService({
      buttonSidebarTopics: () => [],
    });

    const outline = sidebar.buildSidebarTrackOutline();

    expect(outline?.topics.map((topic) => topic.fileTitle)).toEqual([
      "1.1 Introduction",
      "1.2 Validation",
      "2.1 Design",
    ]);

    expect(outline?.topics[2].folderPath[1]).toBe("2. Advanced");
  });

  it("collects overview links only for the current course", () => {
    history.replaceState(null, "", "/c/course");

    document.body.innerHTML = `<main><h1>Course</h1><section><h3>Foundations</h3>
      <a href="/c/course/sections/one/lessons/first">Introduction</a>
      <a href="/c/other/sections/one/lessons/other">Other course</a>
    </section></main>`;

    const sidebar = createSidebarOutlineService({
      buttonSidebarTopics: () => [],
    });

    const overview = createOverviewOutlineService({
      assembleTrackOutline: sidebar.assembleTrackOutline,
      firstNonEmptyHeading,
      sidebarTrackTitle: sidebar.sidebarTrackTitle,
    });

    expect(
      overview
        .buildOverviewTrackOutline()
        ?.topics.map((topic) => topic.fileTitle),
    ).toEqual(["1.1 Introduction"]);
  });

  it("deduplicates card links in a community overview", () => {
    history.replaceState(null, "", "/c/community?pastEvents=true");

    document.body.innerHTML = `<main><h1>Community</h1>
      <a href="/c/community/first"><h2>First event</h2></a>
      <a href="/c/community/first">First</a>
      <a href="/c/community/second"><h2>Second event</h2></a>
      <a href="https://other.example/c/community/third">Other</a>
    </main>`;

    const sidebar = createSidebarOutlineService({
      buttonSidebarTopics: () => [],
    });

    const overview = createOverviewOutlineService({
      assembleTrackOutline: sidebar.assembleTrackOutline,
      firstNonEmptyHeading,
      sidebarTrackTitle: sidebar.sidebarTrackTitle,
    });

    expect(
      overview
        .buildSpacePostsDomOutline()
        ?.topics.map((topic) => topic.fileTitle),
    ).toEqual(["1. First event", "2. Second event"]);
  });

  it("publishes changed outlines once and permits an explicit refresh", async () => {
    history.replaceState(null, "", "/c/course");

    const outline = {
      title: "Course",
      topics: [
        {
          id: "first",
          url: "https://training.example/first",
          fileTitle: "Introduction",
          folderPath: ["Course"],
        },
      ],
    };

    const sendTrackOutline = vi.fn(async () => true);

    const publisher = createTrackOutlinePublisher({
      hiddenFrame: false,
      hiddenOutlinePrefix: "outline:",
      offscreenOutlineState: {
        inFlight: null,
        cachedUrl: "",
        cachedOutline: null,
        attemptedUrls: new Set(),
      },
      buildSidebarTrackOutline: () => null,
      sidebarTopicButtonCount: () => 0,
      buildOverviewTrackOutline: () => outline,
      buildSpacePostsDomOutline: () => null,
      buildTrackOutline: () => null,
      sendTrackOutline,
    });

    const state = { lastOutlineFingerprint: "" };

    await publisher.reportTrackOutline(false, state);
    await publisher.reportTrackOutline(false, state);
    expect(sendTrackOutline).toHaveBeenCalledOnce();
    await publisher.reportTrackOutline(true, state);
    expect(sendTrackOutline).toHaveBeenCalledTimes(2);

    expect(
      publisher.isTrackOutlinePayload({ title: "Empty", topics: [] }),
    ).toBe(false);
  });
});

describe("sidebar outline recovery", () => {
  it("uses serialized links when the sidebar has not hydrated", () => {
    history.replaceState(null, "", "/c/course/sections/one/lessons/first");
    document.body.innerHTML = `<script type="application/json">{"lesson_id":"second","path":"/c/course/sections/one/lessons/third"}</script>`;

    const sidebar = createSidebarOutlineService({
      buttonSidebarTopics: () => [],
    });

    expect(
      sidebar.buildSidebarTrackOutline()?.topics.map((topic) => topic.id),
    ).toEqual(["third", "second"]);
  });

  it("expands each eligible section once and ignores menu controls", () => {
    document.body.innerHTML = `<aside>
      <button aria-expanded="false">Foundations</button>
      <button aria-expanded="false" aria-label="Toggle menu">Menu</button>
      <button aria-expanded="false" aria-haspopup="true">Options</button>
    </aside>`;

    const buttons = document.querySelectorAll("button");
    const clicks = [vi.fn(), vi.fn(), vi.fn()];

    buttons.forEach((button, index) =>
      button.addEventListener("click", clicks[index]),
    );

    const sidebar = createSidebarOutlineService({
      buttonSidebarTopics: () => [],
    });

    expect(sidebar.expandSidebarSections()).toBe(true);
    expect(sidebar.expandSidebarSections()).toBe(false);
    expect(clicks[0]).toHaveBeenCalledOnce();
    expect(clicks[1]).not.toHaveBeenCalled();
    expect(clicks[2]).not.toHaveBeenCalled();
  });

  it("uses button topics when links are missing and rejects non-lesson routes", () => {
    history.replaceState(null, "", "/c/course");

    const sidebar = createSidebarOutlineService({
      buttonSidebarTopics: () => [],
    });

    expect(sidebar.buildSidebarTrackOutline()).toBeNull();
    history.replaceState(null, "", "/c/course/sections/one/lessons/first");
    expect(sidebar.buildSidebarTrackOutline()).toBeNull();
  });
});
