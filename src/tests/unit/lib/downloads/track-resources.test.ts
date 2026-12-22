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
      "pdf",
      "document",
      "image",
      "diagram",
      "slides",
      "markdown",
      "markdown",
    ],
  );

  assert.deepEqual(
    resources.map((resource) => resource.status),
    Array.from({ length: 10 }, () => "pending"),
  );

  assert.deepEqual(
    resources.map((resource) => resource.title),
    [
      "1.1 Sample lesson",
      "1.1 Sample lesson · English",
      "1.1.1 Material Extra - Supplementary session",
      "1.1 guide.pdf",
      "1.1 data.csv",
      "1.1 diagram.png",
      "1.1 System map.svg",
      "1.1 Workshop deck.pdf",
      "1.1.2 Material Extra - Reading notes",
      "1.1 Sample lesson",
    ],
  );
});

test("should label Excalidraw presentation slides as .pptx and other slides as .pdf", () => {
  const resources = createTrackResourcePlan(
    [
      {
        title: "1.2 Slides lesson",
        documents: {
          slides: [
            {
              title: "Excalidraw deck",
              url: "https://link.excalidraw.com/p/readonly/XoVToSQxsHvQoHWsmI6C",
            },
            {
              title: "Standard deck",
              url: "https://slides.example.test/deck",
            },
          ],
        },
      },
    ],
    { mode: "documents", includeSubtitles: false },
  );

  assert.deepEqual(
    resources.map((resource) => resource.title),
    ["1.2 Excalidraw deck.pptx", "1.2 Standard deck.pdf"],
  );
});

test("should align extra video, subtitle, note, and asset prefixes when sharing a linked post source", () => {
  const sharedExtraSource = "https://training.example.test/posts/extra-review";

  const resources = createTrackResourcePlan(
    [
      {
        title: "1.2 Spec lesson",
        url: "https://media.example.test/lesson/video.m3u8",
        extraVideos: [
          {
            title: "Code Review",
            sourceUrl: sharedExtraSource,
            url: "https://media.example.test/extra/video.m3u8",
            subtitles: [
              {
                url: "https://media.example.test/extra/sub.vtt",
                language: "Portuguese",
              },
            ],
          },
        ],
        documents: {
          extraNotes: [
            {
              title: "Code Review",
              sourceUrl: sharedExtraSource,
              markdown: "# Extra note",
            },
          ],
          pdfs: [{ filename: "checklist.pdf", sourceUrl: sharedExtraSource }],
          images: [
            { filename: "cover", sourceUrl: undefined },
            { filename: "1.2 banner", sourceUrl: undefined },
          ],
          files: [],
          diagrams: [],
          slides: [],
        },
      },
    ],
    { mode: "all", includeSubtitles: true },
  );

  assert.deepEqual(
    resources.map((resource) => resource.title),
    [
      "1.2 Spec lesson",
      "1.2.1 Material Extra - Code Review",
      "1.2.1 Material Extra - Code Review · Portuguese",
      "1.2.1 Material Extra - checklist.pdf",
      "1.2 cover",
      "1.2 banner",
      "1.2.1 Material Extra - Code Review",
    ],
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
    ["pdf", "markdown"],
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

  const reusedMarkdown = updateTrackResourceProgress(
    resources[1]!,
    "reused",
    0,
    "Already saved in 1. Abertura · 1.1.1 Material Extra.md",
  );

  assert.equal(reusedMarkdown.percentage, 100);

  assert.equal(
    reusedMarkdown.detail,
    "Already saved in 1. Abertura · 1.1.1 Material Extra.md",
  );

  assert.equal(
    updateTrackResourceProgress(reusedMarkdown, "completed", 100).detail,
    undefined,
  );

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
