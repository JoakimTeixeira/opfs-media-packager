// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTopicRecordIndex } from "../../../page-track-probe/topic-record-index.ts";
import { buildSpaceSectionOutlineTopics } from "../../../page-track-probe/space-section-outline.ts";
import { isObjectRecord } from "../../../page-track-probe/link-extraction.ts";
import { firstStringField } from "../../../page-track-probe/subtitle-records.ts";
import { validIdentifierString } from "../../../page-track-probe/topic-record-index-helpers.ts";
import type {
  KnownTopicEntry,
  ProbedStream,
} from "../../../page-track-probe/types.ts";

function createIndex() {
  const observedState = { scannedDomProps: false };
  const cachedStreamsById = new Map<string, ProbedStream>();
  const knownTopicsByTitle = new Map<string, KnownTopicEntry>();
  const knownTopicsBySectionAndTitle = new Map<string, KnownTopicEntry>();
  const knownTopicsById = new Map<string, KnownTopicEntry>();
  const emitCurrentTrackStream = vi.fn();

  const index = createTopicRecordIndex({
    observedState,
    cachedStreamsById,
    knownTopicsByTitle,
    knownTopicsBySectionAndTitle,
    knownTopicsById,
    emitCurrentTrackStream,
  });

  return {
    index,
    observedState,
    cachedStreamsById,
    knownTopicsById,
    knownTopicsByTitle,
    knownTopicsBySectionAndTitle,
    emitCurrentTrackStream,
  };
}

afterEach(() => {
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

describe("topic record indexing", () => {
  it("indexes nested lessons with their section and caches playable media", () => {
    const services = createIndex();

    services.index.extractTopicsFromJson({
      sections: [
        {
          id: "section-one",
          name: "Foundations",
          lessons: [
            {
              id: "lesson-one",
              name: "Introduction",
              video_url: "https://media.example/intro.mp4",
            },
            { id: "lesson-two", title: "Validation" },
          ],
        },
      ],
    });

    expect(services.knownTopicsById.get("lesson-one")).toMatchObject({
      title: "Introduction",
      sectionId: "section-one",
      sectionTitle: "Foundations",
    });

    expect(services.cachedStreamsById.get("lesson-one")).toMatchObject({
      mediaUrl: "https://media.example/intro.mp4",
    });

    expect(services.knownTopicsById.get("lesson-two")).toMatchObject({
      title: "Validation",
    });

    expect(services.knownTopicsBySectionAndTitle.size).toBe(2);
  });

  it("prefers records with media over earlier incomplete records", () => {
    const services = createIndex();

    services.index.extractTopicsFromJson([
      { id: "lesson", title: "Introduction", section_id: "one" },
      {
        id: "lesson",
        title: "Introduction",
        section_id: "one",
        video_url: "https://media.example/intro.mp4",
      },
    ]);

    expect(services.knownTopicsById.get("lesson")?.mediaUrl).toBe(
      "https://media.example/intro.mp4",
    );

    expect(services.cachedStreamsById.has("lesson")).toBe(true);
  });

  it("scans page properties only once and ignores malformed data", () => {
    const services = createIndex();
    const element = document.createElement("div");

    element.dataset.props = JSON.stringify({
      id: "lesson",
      title: "Introduction",
      lesson_type: "video",
    });

    document.body.append(element);
    services.index.scanDomPropsOnce();
    expect(services.knownTopicsById.has("lesson")).toBe(true);

    element.dataset.props = JSON.stringify({
      id: "other",
      title: "Other",
      lesson_type: "video",
    });

    services.index.scanDomPropsOnce();
    expect(services.knownTopicsById.has("other")).toBe(false);
    expect(services.observedState.scannedDomProps).toBe(true);
  });

  it("builds numbered section outlines and removes duplicate lesson identifiers", () => {
    const topics = buildSpaceSectionOutlineTopics(
      "course",
      "Course",
      [
        null,
        {
          id: "one",
          name: "Foundations",
          lessons: [
            { id: "first", name: "Introduction" },
            { id: "first", name: "Duplicate" },
            { id: "second", title: "Validation" },
            { id: "../unsafe", name: "Invalid" },
          ],
        },
        { id: "two", lessons: [{ id: "third" }] },
      ],
      { validIdentifierString, firstStringField, isObjectRecord },
    );

    expect(topics.map((topic) => topic.fileTitle)).toEqual([
      "1.1 Introduction",
      "1.2 Validation",
      "2.1 Topic 1",
    ]);

    expect(topics[0].folderPath).toEqual(["Course", "1. Foundations"]);
    expect(topics[0].url).toContain("/c/course/sections/one/lessons/first");
  });

  it("skips draft sections and draft topics while preserving sequential numbering", () => {
    const topics = buildSpaceSectionOutlineTopics(
      "track-slug",
      "Sample Track",
      [
        {
          id: "published-one",
          name: "Getting Started",
          status: "published",
          lessons: [
            { id: "topic-a", name: "Intro", status: "published" },
            { id: "topic-draft", name: "Unpublished", status: "draft" },
            { id: "topic-b", name: "Setup", status: "published" },
          ],
        },
        {
          id: "draft-section",
          name: "Hidden Module",
          status: "draft",
          lessons: [{ id: "topic-hidden", name: "Secret", status: "draft" }],
        },
        {
          id: "published-two",
          name: "Execution",
          lessons: [{ id: "topic-c", name: "Delivery" }],
        },
      ],
      { validIdentifierString, firstStringField, isObjectRecord },
    );

    expect(topics.map((topic) => topic.fileTitle)).toEqual([
      "1.1 Intro",
      "1.2 Setup",
      "2.1 Delivery",
    ]);

    expect(topics.map((topic) => topic.folderPath[1])).toEqual([
      "1. Getting Started",
      "1. Getting Started",
      "2. Execution",
    ]);
  });
});
