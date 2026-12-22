// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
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

  expect(list.querySelector("li")?.getAttribute("data-status")).toBe(
    "downloading",
  );

  expect(list.querySelector("li > span:last-child")?.textContent).toBe(
    "Downloading · 40%",
  );

  expect(list.querySelector(".track-resource-kind")?.textContent).toBe("Video");

  expect(overallProgress.value).toBe(40);
  expect(overallLabel.textContent).toBe("Track progress · 40%");
  expect(panel.dataset.trackState).toBe("running");
});

test("should mark the Track panel as completed at 100% when inactive and error when any resource fails", () => {
  const panel = document.createElement("section");
  const list = document.createElement("ol");
  const count = document.createElement("span");
  const overallLabel = document.createElement("span");
  const overallProgress = document.createElement("progress");
  const resources: TrackResourceProgress[] = [];
  const runState = { active: false };

  const view = createTrackResourceView({
    elements: { panel, list, count, overallLabel, overallProgress },
    getResources: () => resources,
    setResources: (nextResources) => {
      resources.splice(0, resources.length, ...nextResources);
    },
    getCurrentResourceId: () => null,
    isTrackRunActive: () => runState.active,
  });

  view.render([resource("completed")]);
  expect(panel.dataset.trackState).toBe("completed");
  expect(count.textContent).toBe("1 of 1 resources complete");

  expect(list.querySelector("li > span:last-child")?.textContent).toBe(
    "Completed",
  );

  view.setProgress("topic-1-video-1", "failed", 0);
  expect(panel.dataset.trackState).toBe("error");
  expect(count.textContent).toBe("0 of 1 resources complete · 1 failed");
  expect(list.querySelector("li")?.getAttribute("data-status")).toBe("failed");

  expect(list.querySelector("li > span:last-child")?.textContent).toBe(
    "Failed",
  );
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

afterEach(() => {
  vi.useRealTimers();
});

test("should display a live estimated countdown alongside overall Track progress", () => {
  vi.useFakeTimers();

  const clock = { nowMs: 1_000 };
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
    now: () => clock.nowMs,
  });

  view.render([resource()]);
  view.setProgress("topic-1-video-1", "downloading", 0);
  expect(overallLabel.textContent).toBe("Track progress · 0%");

  clock.nowMs = 3_000;
  view.setProgress("topic-1-video-1", "downloading", 25);
  expect(overallLabel.textContent).toBe("Track progress · 25% · ~6s left");

  clock.nowMs = 4_000;
  vi.advanceTimersByTime(1_000);
  expect(overallLabel.textContent).toBe("Track progress · 25% · ~5s left");

  clock.nowMs = 9_000;
  view.setProgress("topic-1-video-1", "completed", 100);
  expect(overallLabel.textContent).toBe("Track progress · 100%");
});

test("should clear the countdown timer when the Track run stops even with pending resources", () => {
  vi.useFakeTimers();

  const clock = { nowMs: 1_000 };
  const runState = { active: true };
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
    isTrackRunActive: () => runState.active,
    now: () => clock.nowMs,
  });

  view.render([
    resource(),
    { ...resource(), id: "topic-2-video-1", topicOrder: 2, title: "Topic 2" },
  ]);

  view.setProgress("topic-1-video-1", "downloading", 0);
  clock.nowMs = 3_000;
  view.setProgress("topic-1-video-1", "downloading", 50);
  expect(overallLabel.textContent).toContain("left");

  runState.active = false;
  view.refreshOverallProgress();
  expect(overallLabel.textContent).toBe("Track progress · 25%");
});

test("should separate skipped resources from downloaded resources in the count summary", () => {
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
    getCurrentResourceId: () => null,
    isTrackRunActive: () => false,
  });

  view.render([
    resource("completed"),
    {
      ...resource("skipped"),
      id: "topic-2-video-1",
      topicOrder: 2,
      title: "Skipped lesson",
      percentage: 100,
    },
    {
      ...resource("failed"),
      id: "topic-3-video-1",
      topicOrder: 3,
      title: "Failed lesson",
      percentage: 0,
    },
  ]);

  expect(count.textContent).toBe(
    "1 of 3 resources complete · 1 skipped · 1 failed",
  );

  expect(panel.dataset.trackState).toBe("error");
});

test("should render Reused status pill, saved location subtitle, and reused summary count", () => {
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
    getCurrentResourceId: () => null,
    isTrackRunActive: () => false,
  });

  view.render([
    resource("completed"),
    {
      ...resource("pending"),
      id: "topic-2-markdown-1",
      topicOrder: 2,
      kind: "markdown",
      title: "2.1.1 Material Extra - Acesso ao Github da TLC",
    },
  ]);

  view.setProgress(
    "topic-2-markdown-1",
    "reused",
    100,
    "Already saved in 1. Abertura · 1.1.1 Material Extra - Acesso ao Github da TLC.md",
  );

  const reusedRow = list.querySelector(
    '[data-resource-id="topic-2-markdown-1"]',
  );

  expect(reusedRow?.getAttribute("data-status")).toBe("reused");

  expect(reusedRow?.querySelector(".track-resource-state")?.textContent).toBe(
    "Reused",
  );

  expect(
    (reusedRow?.querySelector(".track-resource-detail") as HTMLElement | null)
      ?.hidden,
  ).toBe(false);

  expect(reusedRow?.querySelector(".track-resource-detail")?.textContent).toBe(
    "Already saved in 1. Abertura · 1.1.1 Material Extra - Acesso ao Github da TLC.md",
  );

  expect(count.textContent).toBe("2 of 2 resources complete");
  expect(panel.dataset.trackState).toBe("completed");
});
