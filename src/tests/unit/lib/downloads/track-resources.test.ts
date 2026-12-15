import assert from "node:assert/strict";
import { test } from "vitest";
import {
  createTrackResourcePlan,
  overallTrackProgress,
  updateTrackResourceProgress,
} from "../../../../lib/downloads/track-resources.ts";

test("should list every selected topic resource in Track order", () => {
  const resources = createTrackResourcePlan(
    [
      {
        title: "1.1 Sample lesson",
        url: "https://media.example.test/lesson/video.m3u8",
        subtitles: [
          {
            url: "https://media.example.test/lesson/subtitle.vtt",
            language: "English",
          },
        ],
        extraVideos: [
          {
            title: "Supplementary session",
            url: "https://media.example.test/session/video.m3u8",
          },
        ],
        documents: {
          markdown: "# Sample lesson",
          extraNotes: [
            { title: "Reading notes", markdown: "# Notes" },
            { title: "Empty notes", markdown: " " },
          ],
          pdfs: [{ filename: "guide.pdf" }],
          images: [{ filename: "diagram.png" }],
          files: [{ filename: "data.csv" }],
          diagrams: [{ title: "System map" }],
          slides: [{ title: "Workshop deck" }],
        },
      },
    ],
    { mode: "all", includeSubtitles: true },
  );

  assert.deepEqual(
    resources.map((resource) => resource.kind),
    [
      "video",
      "subtitle",
      "video",
      "markdown",
      "markdown",
      "pdf",
      "image",
      "document",
      "diagram",
      "slides",
    ],
  );

  assert.deepEqual(
    resources.map((resource) => resource.status),
    Array.from({ length: 10 }, () => "pending"),
  );
});

test("should omit videos, subtitles, or documents according to Track download mode", () => {
  const topics = [
    {
      title: "1.1 Sample lesson",
      url: "https://media.example.test/lesson/video.m3u8",
      subtitles: [{ url: "https://media.example.test/lesson/subtitle.vtt" }],
      documents: {
        markdown: "# Sample lesson",
        pdfs: [{ filename: "guide.pdf" }],
        images: [],
        diagrams: [],
        slides: [],
      },
    },
  ];

  assert.deepEqual(
    createTrackResourcePlan(topics, {
      mode: "videos",
      includeSubtitles: false,
    }).map((resource) => resource.kind),
    ["video"],
  );

  assert.deepEqual(
    createTrackResourcePlan(topics, {
      mode: "documents",
      includeSubtitles: true,
    }).map((resource) => resource.kind),
    ["markdown", "pdf"],
  );

  assert.deepEqual(
    createTrackResourcePlan(
      [
        {
          title: "1.2 Reading topic",
          subtitles: [
            {
              url: "https://media.example.test/reading/transcript.vtt",
              language: "English",
            },
          ],
        },
      ],
      { mode: "all", includeSubtitles: true },
    ).map((resource) => resource.kind),
    ["subtitle"],
  );
});

test("should calculate individual and overall Track progress from file percentages", () => {
  const resources = createTrackResourcePlan(
    [
      {
        title: "1.1 Sample lesson",
        url: "https://media.example.test/lesson/video.m3u8",
        documents: {
          markdown: "# Sample lesson",
          images: [],
          pdfs: [],
          diagrams: [],
          slides: [],
        },
      },
    ],
    { mode: "all", includeSubtitles: false },
  );

  const downloadingVideo = updateTrackResourceProgress(
    resources[0]!,
    "downloading",
    42,
  );

  const skippedMarkdown = updateTrackResourceProgress(
    resources[1]!,
    "skipped",
    0,
  );

  assert.equal(downloadingVideo.percentage, 42);
  assert.equal(skippedMarkdown.percentage, 100);

  assert.equal(
    updateTrackResourceProgress(resources[0]!, "pending", 42).percentage,
    0,
  );

  assert.equal(overallTrackProgress([downloadingVideo, skippedMarkdown]), 71);
  assert.equal(overallTrackProgress([]), 0);

  assert.equal(
    updateTrackResourceProgress(downloadingVideo, "downloading", 160)
      .percentage,
    100,
  );
});
