// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  buildEmptyTopicState,
  buildResourceLegend,
  buildTopicRow,
  updateSelectionControls,
  type TrackTopicListContext,
} from "../../../track/topic-list.ts";
import type { DiscoveredTopic, TrackScan } from "../../../track-view.ts";

const topic: DiscoveredTopic = {
  topicIndex: 2,
  title: "Request validation",
  folderPath: ["Course", "Security"],
  url: "https://media.example/video.mp4",
  qualityOptions: [],
  subtitles: [
    { url: "https://media.example/en.vtt", language: "en", label: "English" },
  ],
};

const scan: TrackScan = {
  title: "Course",
  nextTopicIndex: 1,
  topics: { length: 1 },
  status: "ready",
  discovered: [topic],
};

function createContext(): TrackTopicListContext {
  return {
    activeDownloadMode: () => "all",
    deselectedTopicIndices: new Set(),
    selectionCount: document.createElement("span"),
    selectAllButton: document.createElement("button"),
    deselectAllButton: document.createElement("button"),
    downloadAll: document.createElement("button"),
    latestScan: () => scan,
  };
}

describe("track topic list", () => {
  it("shows scanning and empty states and names every resource column", () => {
    expect(buildEmptyTopicState("scanning").textContent).toContain(
      "scan finds",
    );

    expect(buildEmptyTopicState("ready").textContent).toContain(
      "No downloadable content",
    );

    expect(
      buildResourceLegend().querySelectorAll(".resource-column"),
    ).toHaveLength(9);
  });

  it("updates selection and accessible resource descriptions when a topic is deselected", () => {
    const context = createContext();
    const row = buildTopicRow(topic, "all", context);
    const checkbox = row.querySelector("input");

    expect(checkbox?.checked).toBe(true);

    expect(
      row
        .querySelector('[aria-label^="Subtitles"]')
        ?.getAttribute("aria-label"),
    ).toContain("en");

    if (!checkbox) {
      throw new Error("Missing topic checkbox");
    }

    checkbox.checked = false;
    checkbox.dispatchEvent(new Event("change"));
    expect(context.deselectedTopicIndices.has(2)).toBe(true);
    expect(row.classList.contains("deselected")).toBe(true);
    expect(context.downloadAll.disabled).toBe(true);
    expect(context.selectionCount?.textContent).toContain("0 of 1");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    expect(context.downloadAll.disabled).toBe(false);
  });

  it("disables downloading while scanning and for an empty selection", () => {
    const context = createContext();

    updateSelectionControls({ ...scan, status: "scanning" }, context);
    expect(context.downloadAll.disabled).toBe(true);
    updateSelectionControls({ ...scan, discovered: [] }, context);
    expect(context.selectAllButton?.disabled).toBe(true);
    expect(context.deselectAllButton?.disabled).toBe(true);
  });
});
