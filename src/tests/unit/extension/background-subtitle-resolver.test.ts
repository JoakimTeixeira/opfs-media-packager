import { describe, expect, test, vi } from "vitest";
import { createSubtitleResolver } from "../../../background/subtitle-resolver.ts";

describe("discovered subtitle validation", () => {
  test("should reject unsafe addresses before inspecting subtitle content", async () => {
    const inspectSubtitle = vi.fn();
    const resolver = createSubtitleResolver(inspectSubtitle);

    await expect(
      resolver.resolveExtraSubtitle(
        "javascript:alert(1)",
        "https://academy.example.test",
      ),
    ).resolves.toBeNull();

    expect(inspectSubtitle).not.toHaveBeenCalled();
  });

  test("should keep a safe subtitle with its declared language without an extra request", async () => {
    const inspectSubtitle = vi.fn();
    const resolver = createSubtitleResolver(inspectSubtitle);

    await expect(
      resolver.resolveExtraSubtitle(
        {
          url: "https://captions.example.test/lesson.vtt",
          language: "en",
          label: "English",
        },
        "https://academy.example.test/c/course-a/lessons/intro",
      ),
    ).resolves.toEqual({
      url: "https://captions.example.test/lesson.vtt",
      label: "English",
      language: "English",
    });

    expect(inspectSubtitle).not.toHaveBeenCalled();
  });

  test("should inspect an unlabeled safe subtitle before accepting it", async () => {
    const inspectSubtitle = vi.fn().mockResolvedValue({
      language: "Portuguese",
      resolvedUrl: "https://captions.example.test/lesson.vtt",
    });

    const resolver = createSubtitleResolver(inspectSubtitle);

    await expect(
      resolver.resolveExtraSubtitle(
        "https://captions.example.test/lesson.vtt",
        "https://academy.example.test/c/course-a/lessons/intro",
      ),
    ).resolves.toMatchObject({ language: "Portuguese" });

    expect(inspectSubtitle).toHaveBeenCalledTimes(1);
  });
});
