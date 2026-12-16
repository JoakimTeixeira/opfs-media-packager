// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTrackOutlinePublisher } from "../../../content/track-outline-publisher.ts";

const outline = {
  title: "Course",
  topics: [
    {
      id: "first",
      url: "https://course.example/first",
      fileTitle: "Introduction",
      folderPath: ["Course"],
    },
  ],
};

function createPublisher() {
  const offscreenOutlineState = {
    inFlight: null as {
      outline: Promise<typeof outline | null>;
      cancel: () => void;
    } | null,
    cachedUrl: "",
    cachedOutline: null as typeof outline | null,
    attemptedUrls: new Set<string>(),
  };

  const sendTrackOutline = vi.fn(async () => true);

  const publisher = createTrackOutlinePublisher({
    hiddenFrame: false,
    hiddenOutlinePrefix: "outline:",
    offscreenOutlineState,
    buildSidebarTrackOutline: () => null,
    sidebarTopicButtonCount: () => 0,
    buildOverviewTrackOutline: () => null,
    buildSpacePostsDomOutline: () => null,
    buildTrackOutline: () => outline,
    sendTrackOutline,
  });

  return { publisher, offscreenOutlineState, sendTrackOutline };
}

afterEach(() => {
  history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("offscreen track outline publishing", () => {
  it("reuses the in-flight request and cancels it after the response timeout", async () => {
    vi.useFakeTimers();
    history.replaceState(null, "", "/c/course/sections/one/lessons/first");
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(800);
    vi.spyOn(document.body, "append").mockImplementation(() => {});

    const { publisher, offscreenOutlineState, sendTrackOutline } =
      createPublisher();

    const state = { lastOutlineFingerprint: "" };
    const first = publisher.reportTrackOutline(true, state);
    const second = publisher.reportTrackOutline(true, state);

    expect(offscreenOutlineState.attemptedUrls.has(location.href)).toBe(true);
    expect(offscreenOutlineState.inFlight).not.toBeNull();
    await vi.runAllTimersAsync();
    await Promise.all([first, second]);
    expect(offscreenOutlineState.inFlight).toBeNull();
    expect(sendTrackOutline).not.toHaveBeenCalled();
  });

  it("publishes the visible sidebar and suppresses duplicate fingerprints", async () => {
    history.replaceState(null, "", "/c/course/sections/one/lessons/first");
    document.body.innerHTML = "<aside></aside>";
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
      buildSidebarTrackOutline: () => outline,
      sidebarTopicButtonCount: () => 1,
      buildOverviewTrackOutline: () => null,
      buildSpacePostsDomOutline: () => null,
      buildTrackOutline: () => null,
      sendTrackOutline,
    });

    const state = { lastOutlineFingerprint: "" };

    await publisher.reportTrackOutline(false, state);
    await publisher.reportTrackOutline(false, state);
    expect(sendTrackOutline).toHaveBeenCalledOnce();
    document.body.innerHTML = "";
  });
});
