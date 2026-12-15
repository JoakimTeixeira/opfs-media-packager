import { describe, expect, test } from "vitest";
import {
  completedTrackDetails,
  directVideoFilename,
  emptyTrackErrorMessage,
  isTopicAlreadyCompleted,
  preferredTopicQuality,
} from "../../../app/track-download-rules.ts";
import type { TrackTopicDownload } from "../../../app/track-download-types.ts";

const topic: TrackTopicDownload = {
  topicIndex: 4,
  title: "Request validation",
  url: "https://media.example.test/master.m3u8",
  qualityOptions: [
    { url: "https://media.example.test/1080.m3u8", label: "1080p" },
    { url: "https://media.example.test/720.m3u8", label: "720p" },
    { url: "https://media.example.test/480.m3u8", label: "480p" },
  ],
};

describe("track download rules", () => {
  test("should choose a requested maximum resolution or the smallest option", () => {
    expect(preferredTopicQuality(topic, "best", "720")?.label).toBe("720p");

    expect(preferredTopicQuality(topic, "best", "smallest")?.label).toBe(
      "480p",
    );
  });

  test("should choose the preferred label or the best available fallback", () => {
    expect(preferredTopicQuality(topic, "720p")?.label).toBe("720p");
    expect(preferredTopicQuality(topic, "missing")?.label).toBe("1080p");

    expect(
      preferredTopicQuality({ ...topic, qualityOptions: [] }, "best"),
    ).toBeNull();
  });

  test("should distinguish completed topics from topics without a completed index", () => {
    expect(isTopicAlreadyCompleted(topic, new Set([4]))).toBe(true);
    expect(isTopicAlreadyCompleted(topic, new Set([3]))).toBe(false);

    expect(
      isTopicAlreadyCompleted({ title: "Unindexed topic" }, new Set()),
    ).toBe(false);
  });

  test("should keep the source video extension and supply safe fallbacks", () => {
    expect(
      directVideoFilename(
        "Recorded lesson.webm",
        "https://media.example.test/watch.webm?token=redacted",
      ),
    ).toBe("Recorded lesson.webm");

    expect(
      directVideoFilename(
        "Recorded lesson",
        "https://media.example.test/watch",
      ),
    ).toBe("Recorded lesson.mp4");
  });

  test("should describe completed and empty track outcomes in the selected mode", () => {
    expect(emptyTrackErrorMessage("documents")).toContain(
      "companion documents",
    );

    expect(emptyTrackErrorMessage("videos")).toContain("videos");

    expect(
      completedTrackDetails(2, "topics", "documents", {
        downloaded: 2,
        skippedExisting: 0,
        skippedVideoCount: 0,
        completedTopics: 2,
      }),
    ).toBe(
      "Companion documents from 2 topics saved in the selected track folders.",
    );
  });
});
