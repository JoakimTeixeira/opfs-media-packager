import { describe, expect, test } from "vitest";
import {
  removeHtmlTags,
  removeTrailingSiteSuffix,
  trimCharactersAtEdges,
  trimTrailingCharacters,
  stripTrailingDuration,
  trailingSiteSuffix,
} from "../../../../lib/shared/text-normalization.ts";

describe("text normalization", () => {
  test("should trim selected characters from the end without changing inner text", () => {
    expect(trimTrailingCharacters("topic///", "/")).toBe("topic");
    expect(trimTrailingCharacters("topic./-", ".-/")).toBe("topic");
  });

  test("should trim selected punctuation plus whitespace from both edges", () => {
    expect(trimCharactersAtEdges(" .. lesson -  ", ".-", true)).toBe("lesson");
  });

  test("should replace complete HTML tags while preserving incomplete markup", () => {
    expect(removeHtmlTags("Before <b>bold</b> after <> unfinished <tag")).toBe(
      "Before  bold  after <> unfinished <tag",
    );
  });

  test("should separate a bounded site suffix from a page title", () => {
    expect(trailingSiteSuffix("Lesson title | Course platform")).toEqual({
      prefix: "Lesson title",
      suffix: "Course platform",
    });

    expect(removeTrailingSiteSuffix("Lesson title · Course platform")).toBe(
      "Lesson title",
    );
  });

  test("should retain titles with missing, malformed, or oversized suffixes", () => {
    expect(trailingSiteSuffix("Lesson title")).toBeNull();
    expect(trailingSiteSuffix("Lesson title |X")).toBeNull();
    expect(trailingSiteSuffix(`Lesson title | ${"x".repeat(61)}`)).toBeNull();
    expect(removeTrailingSiteSuffix("Lesson title |X")).toBe("Lesson title |X");
  });

  test("should remove a trailing duration with two or three time segments", () => {
    expect(stripTrailingDuration("Topic 1:30")).toBe("Topic");
    expect(stripTrailingDuration("Topic 12:34:56")).toBe("Topic");
    expect(stripTrailingDuration("Topic 1:30:45")).toBe("Topic");
    expect(stripTrailingDuration("Topic1:30")).toBe("Topic");
    expect(stripTrailingDuration("1:30")).toBe("");
    expect(stripTrailingDuration(":ab:cd")).toBe(":ab:cd");

    expect(stripTrailingDuration("Topic without a duration")).toBe(
      "Topic without a duration",
    );
  });
});
