// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSidebarNavigationService } from "../../../content/sidebar-navigation.ts";
import { sidebarTopicButtons } from "../../../content/sidebar-topic-candidates.ts";

function renderSidebar() {
  document.body.innerHTML = `<aside>
    <section><h2>First section</h2>
      <button><span>Introduction</span><span>Lesson</span></button>
      <button><span>Request validation</span><span>Lesson</span></button>
    </section>
    <section><h2>Second section</h2>
      <button><span>Introduction</span><span>Lesson</span></button>
    </section>
  </aside>`;
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("sidebar topic navigation", () => {
  it("clicks the matching title in the requested section", async () => {
    renderSidebar();
    const buttons = sidebarTopicButtons() as HTMLButtonElement[];

    expect(buttons).toHaveLength(3);
    const click = vi.fn();

    buttons[2].addEventListener("click", click);
    const resetSubtitleTrackingForNavigation = vi.fn();

    const navigation = createSidebarNavigationService({
      resetSubtitleTrackingForNavigation,
      expandSidebarSections: () => false,
    });

    expect(
      await navigation.clickSidebarTopic(0, "Introduction", "Second section"),
    ).toEqual({ ok: true });

    expect(click).toHaveBeenCalledOnce();
    expect(resetSubtitleTrackingForNavigation).toHaveBeenCalledOnce();
  });

  it("waits for a dynamically rendered topic before clicking", async () => {
    const navigation = createSidebarNavigationService({
      resetSubtitleTrackingForNavigation: vi.fn(),
      expandSidebarSections: () => false,
    });

    const result = navigation.clickSidebarTopic(
      undefined,
      "Request validation",
    );

    renderSidebar();
    const click = vi.fn();

    sidebarTopicButtons()[1].addEventListener("click", click);
    expect(await result).toEqual({ ok: true });
    expect(click).toHaveBeenCalledOnce();
  });

  it("falls back to the topic index after waiting for an unmatched title", async () => {
    vi.useFakeTimers();
    renderSidebar();
    const click = vi.fn();

    sidebarTopicButtons()[1].addEventListener("click", click);

    const navigation = createSidebarNavigationService({
      resetSubtitleTrackingForNavigation: vi.fn(),
      expandSidebarSections: () => false,
    });

    const result = navigation.clickSidebarTopic(1, "Unknown title");

    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toEqual({ ok: true });
    expect(click).toHaveBeenCalledOnce();
  });

  it("reports failure when no topic appears", async () => {
    vi.useFakeTimers();

    const navigation = createSidebarNavigationService({
      resetSubtitleTrackingForNavigation: vi.fn(),
      expandSidebarSections: () => true,
    });

    const result = navigation.clickSidebarTopic(0, "Missing");

    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toEqual({ ok: false });
  });
});

describe("sidebar navigation edge cases", () => {
  it("recognizes the active topic without resetting subtitles", async () => {
    document.body.innerHTML = `<aside><section><h2>Foundations</h2><div><span>Introduction</span><span>Lesson</span></div>
      <button><span>Request validation</span><span>Lesson</span></button></section></aside>`;

    const reset = vi.fn();

    const navigation = createSidebarNavigationService({
      resetSubtitleTrackingForNavigation: reset,
      expandSidebarSections: () => false,
    });

    expect(
      await navigation.clickSidebarTopic(undefined, "Introduction"),
    ).toEqual({ ok: true, alreadyActive: true });

    expect(reset).not.toHaveBeenCalled();
  });

  it("matches an unambiguous truncated title", async () => {
    document.body.innerHTML = `<aside><section><h2>Foundations</h2>
      <button><span>Understanding request</span><span>Lesson</span></button>
      <button><span>Unrelated topic</span><span>Lesson</span></button></section></aside>`;

    const click = vi.fn();

    sidebarTopicButtons()[0].addEventListener("click", click);

    const navigation = createSidebarNavigationService({
      resetSubtitleTrackingForNavigation: vi.fn(),
      expandSidebarSections: () => false,
    });

    expect(
      await navigation.clickSidebarTopic(
        undefined,
        "Understanding request validation",
      ),
    ).toEqual({ ok: true });

    expect(click).toHaveBeenCalledOnce();
  });

  it("avoids index fallback while sections are expanding", async () => {
    vi.useFakeTimers();
    renderSidebar();
    const click = vi.fn();

    sidebarTopicButtons()[0].addEventListener("click", click);

    const navigation = createSidebarNavigationService({
      resetSubtitleTrackingForNavigation: vi.fn(),
      expandSidebarSections: () => true,
    });

    const result = navigation.clickSidebarTopic(0, "Missing title");

    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toEqual({ ok: false });
    expect(click).not.toHaveBeenCalled();
  });
});
