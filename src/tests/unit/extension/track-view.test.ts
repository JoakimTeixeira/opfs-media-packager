import { expect, test } from "vitest";
import {
  downloadButtonLabel,
  emptySelectionLabel,
  hasTopicVideo,
  isTopicSelectable,
  topicResourceCounts,
  trackRenderSignature,
  uniqueTopicSubtitleLanguages,
  scanStatusCopy,
  selectedIndicesForScan,
  setTopicSelected,
  selectionUnitLabel,
  type DiscoveredTopic,
  type TrackScan,
} from "../../../track-view.ts";

const video: DiscoveredTopic = {
  topicIndex: 0,
  title: "First topic",
  url: "https://media.example/first.m3u8",
  folderPath: ["Track"],
  qualityOptions: [],
  subtitles: [
    {
      url: "https://media.example/en.vtt",
      language: "English",
      label: "English",
    },
  ],
};

const empty: DiscoveredTopic = {
  topicIndex: 1,
  title: "Unavailable topic",
  folderPath: [],
  qualityOptions: [],
};

const scan: TrackScan = {
  title: "Track",
  nextTopicIndex: 2,
  topics: { length: 2 },
  status: "ready",
  discovered: [video, empty],
};

test("should select eligible topics while respecting unchecked topics", () => {
  expect(hasTopicVideo(video)).toBe(true);
  expect(hasTopicVideo(empty)).toBe(false);
  expect(isTopicSelectable(video, "videos")).toBe(true);
  expect(isTopicSelectable(empty, "all")).toBe(false);
  expect(selectedIndicesForScan(scan, "all", new Set())).toEqual([0]);
  expect(selectedIndicesForScan(scan, "all", new Set([0]))).toEqual([]);
  const deselected = new Set<number>();

  setTopicSelected(deselected, 0, false);
  expect(deselected.has(0)).toBe(true);
  setTopicSelected(deselected, 0, true);
  expect(deselected.has(0)).toBe(false);
});

test("should describe selection and count available topic resources", () => {
  expect(downloadButtonLabel(0, 0, "documents")).toBe("Download documents");
  expect(downloadButtonLabel(0, 2, "all")).toBe("Select at least one topic");
  expect(downloadButtonLabel(1, 2, "videos")).toBe("Download 1 selected topic");
  expect(downloadButtonLabel(2, 2, "all")).toBe("Download all 2 topics");
  expect(selectionUnitLabel("all", false)).toBe("topic");
  expect(selectionUnitLabel("videos", true)).toBe("video");

  expect(emptySelectionLabel("documents")).toBe(
    "No companion documents detected yet",
  );

  expect(topicResourceCounts(video)).toMatchObject([
    { kind: "video", count: 1 },
    { kind: "quality", count: 0 },
    { kind: "subtitle", count: 1 },
    { kind: "markdown", count: 0 },
    { kind: "pdf", count: 0 },
    { kind: "image", count: 0 },
    { kind: "file", count: 0 },
    { kind: "diagram", count: 0 },
    { kind: "slides", count: 0 },
  ]);
});

test("should count each subtitle language once per Topic", () => {
  const topic: DiscoveredTopic = {
    ...video,
    subtitles: [
      {
        url: "https://media.example/first-portuguese.vtt",
        language: "Portuguese",
        label: "Portuguese",
      },
      {
        url: "https://media.example/duplicate-portuguese.vtt",
        language: " portuguese ",
        label: "Portuguese",
      },
      {
        url: "https://media.example/english.vtt",
        language: "English",
        label: "English",
      },
    ],
  };

  expect(
    topicResourceCounts(topic).find((resource) => resource.kind === "subtitle")
      ?.count,
  ).toBe(2);

  expect(uniqueTopicSubtitleLanguages(topic)).toEqual([
    "Portuguese",
    "English",
  ]);

  const updatedTopic: DiscoveredTopic = {
    ...topic,
    subtitles: topic.subtitles?.map((subtitle) =>
      subtitle.language === "English"
        ? { ...subtitle, language: "French" }
        : subtitle,
    ),
  };

  expect(trackRenderSignature("all", [updatedTopic])).not.toBe(
    trackRenderSignature("all", [topic]),
  );
});

test("should count companion resources by downloadable file type", () => {
  const topic: DiscoveredTopic = {
    ...video,
    extraVideos: [
      {
        title: "Alternate stream",
        url: "https://media.example/alternate.m3u8",
      },
    ],
    qualityOptions: [
      { label: "720p", url: "https://media.example/720.m3u8" },
      { label: "1080p", url: "https://media.example/1080.m3u8" },
    ],
    subtitles: [
      ...(video.subtitles ?? []),
      {
        url: "https://media.example/fr.vtt",
        language: "French",
        label: "French",
      },
    ],
    documents: {
      markdown: "# Notes",
      extraNotes: [{ title: "Reference", markdown: "Notes" }],
      pdfs: [
        {
          kind: "pdf",
          url: "https://assets.example/guide.pdf",
          filename: "guide.pdf",
        },
      ],
      images: [
        {
          kind: "image",
          url: "https://assets.example/diagram.png",
          filename: "diagram.png",
        },
      ],
      files: [
        {
          kind: "md",
          url: "https://assets.example/reference.md",
          filename: "reference.md",
        },
        {
          kind: "pdf",
          url: "https://assets.example/appendix.pdf",
          filename: "appendix.pdf",
        },
        {
          kind: "image",
          url: "https://assets.example/photo.png",
          filename: "photo.png",
        },
        {
          kind: "docx",
          url: "https://assets.example/brief.docx",
          filename: "brief.docx",
        },
        {
          kind: "xlsx",
          url: "https://assets.example/metrics.xlsx",
          filename: "metrics.xlsx",
        },
        {
          kind: "pptx",
          url: "https://assets.example/lesson-slides.pptx",
          filename: "lesson-slides.pptx",
        },
      ],
      diagrams: [
        { kind: "diagram", url: "https://assets.example/flow", title: "Flow" },
      ],
      slides: [
        { kind: "slides", url: "https://assets.example/deck", title: "Deck" },
      ],
    },
  };

  expect(topicResourceCounts(topic)).toMatchObject([
    { kind: "video", count: 2 },
    { kind: "quality", count: 2 },
    { kind: "subtitle", count: 2 },
    { kind: "markdown", count: 3 },
    { kind: "pdf", count: 2 },
    { kind: "image", count: 2 },
    { kind: "file", count: 2 },
    { kind: "diagram", count: 1 },
    { kind: "slides", count: 2 },
  ]);
});

test("should describe scanning and rate limiting and update render signatures", () => {
  expect(
    scanStatusCopy({ ...scan, status: "scanning" }, 1, 1, "all", true)
      .progressText,
  ).toBe("Checking topic 1 of 2…");

  expect(
    scanStatusCopy({ ...scan, rateLimited: true }, 2, 1, "videos", true)
      .progressText,
  ).toContain("Rate limit reached");

  expect(trackRenderSignature("all", [video])).not.toBe(
    trackRenderSignature("videos", [video]),
  );
});
