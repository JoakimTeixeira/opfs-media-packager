// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { collectPageDirectVideos } from "../../../content/direct-video-report.ts";
import { updateTrackResourceProgress } from "../../../lib/downloads/track-resources.ts";

describe("initial page video detection", () => {
  it("collects distinct direct video sources from the initial DOM", () => {
    const root = document.createElement("main");

    root.innerHTML = `
      <video src="/first.mp4"></video>
      <video><source src="/second.webm"></video>
      <video src="/first.mp4"></video>
      <video src="blob:https://training.example/temporary"></video>
    `;

    expect(
      collectPageDirectVideos(root, "https://training.example/lesson"),
    ).toEqual([
      "https://training.example/first.mp4",
      "https://training.example/second.webm",
    ]);
  });

  it("resets failed resource progress even when a previous percentage was reported", () => {
    const resource = {
      id: "topic-0-video-0",
      topicOrder: 0,
      topicTitle: "Lesson",
      kind: "video" as const,
      ordinal: 0,
      title: "Video",
      status: "downloading" as const,
      percentage: 75,
    };

    expect(
      updateTrackResourceProgress(
        resource,
        "failed",
        75,
        "Failed after 3 retries",
      ),
    ).toMatchObject({
      status: "failed",
      percentage: 0,
      detail: "Failed after 3 retries",
    });
  });
});
