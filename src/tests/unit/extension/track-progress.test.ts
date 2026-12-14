// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { createTrackResourceView } from "../../../app/track-progress.ts";
import type { TrackResourceProgress } from "../../../lib/downloads/track-resources.ts";

function resource(status: TrackResourceProgress["status"] = "pending") {
  return {
    id: "topic-1-video-1",
    topicOrder: 1,
    topicTitle: "Topic 1",
    kind: "video",
    ordinal: 1,
    title: "Session recording",
    status,
    percentage: status === "completed" ? 100 : 0,
  } satisfies TrackResourceProgress;
}

test("should show each resource and update its progress in the Track panel", () => {
  const panel = document.createElement("section");
  const list = document.createElement("ol");
  const count = document.createElement("span");
  const overallLabel = document.createElement("span");
  const overallProgress = document.createElement("progress");
  const resources: TrackResourceProgress[] = [];

  const view = createTrackResourceView({
    elements: { panel, list, count, overallLabel, overallProgress },
    getResources: () => resources,
    setResources: (nextResources) => {
      resources.splice(0, resources.length, ...nextResources);
    },
    getCurrentResourceId: () => "topic-1-video-1",
  });

  view.render([resource()]);

  expect(panel.hidden).toBe(false);

  expect(list.querySelector(".track-resource-title")?.textContent).toBe(
    "Session recording",
  );

  expect(view.resourceId(1, "video", 1)).toBe("topic-1-video-1");

  view.setProgress("topic-1-video-1", "downloading", 40);

  expect(list.querySelector("progress")?.value).toBe(40);

  expect(list.querySelector("li > span:last-child")?.textContent).toBe(
    "downloading · 40%",
  );

  expect(overallProgress.value).toBe(40);
  expect(overallLabel.textContent).toBe("Track progress · 40%");
});

test("should hide the Track resource panel when no resources are available", () => {
  const panel = document.createElement("section");
  const count = document.createElement("span");
  const resources: TrackResourceProgress[] = [];

  const view = createTrackResourceView({
    elements: {
      panel,
      list: document.createElement("ol"),
      count,
      overallLabel: document.createElement("span"),
      overallProgress: document.createElement("progress"),
    },
    getResources: () => resources,
    setResources: (nextResources) => {
      resources.splice(0, resources.length, ...nextResources);
    },
    getCurrentResourceId: () => null,
  });

  view.render([]);

  expect(panel.hidden).toBe(true);
  expect(count.textContent).toBe("0 of 0 resources complete");
});
