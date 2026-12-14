// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import { createTrackOutlinePublisher } from "../../../content/track-outline-publisher.ts";
import type { TrackOutline } from "../../../lib/track/track-plan.ts";

const outline: TrackOutline = {
  title: "Course",
  topics: [
    {
      id: "topic-1",
      url: "https://academy.example.test/c/course/sections/section/lessons/one",
      fileTitle: "1. Request validation",
      folderPath: ["Course"],
    },
  ],
};

describe("track outline publishing", () => {
  test("should publish a changed outline once until a forced refresh", async () => {
    const sendTrackOutline = vi.fn(async () => undefined);

    const publisher = createTrackOutlinePublisher({
      hiddenFrame: false,
      hiddenOutlinePrefix: "outline:",
      offscreenOutlineState: {
        inFlight: null,
        cachedUrl: "",
        cachedOutline: null,
        attemptedUrls: new Set<string>(),
      },
      buildSidebarTrackOutline: () => outline,
      sidebarTopicButtonCount: () => 1,
      buildOverviewTrackOutline: () => null,
      buildSpacePostsDomOutline: () => null,
      buildTrackOutline: () => null,
      sendTrackOutline,
    });

    const state = { lastOutlineFingerprint: "" };

    await publisher.publishTrackOutline(outline, false, state);
    await publisher.publishTrackOutline(outline, false, state);
    await publisher.publishTrackOutline(outline, true, state);

    expect(sendTrackOutline).toHaveBeenCalledTimes(2);
    expect(publisher.isTrackOutlinePayload(outline)).toBe(true);

    expect(
      publisher.isTrackOutlinePayload({ title: "Course", topics: [] }),
    ).toBe(false);
  });
});
