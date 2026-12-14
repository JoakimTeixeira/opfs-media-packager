import { afterEach, describe, expect, test, vi } from "vitest";
import { createSourceMediaService } from "../../../app/source-media.ts";

afterEach(() => vi.unstubAllGlobals());

describe("source page media requests", () => {
  test("should use the signed-in course tab for course API resources", async () => {
    const sendMessage = vi.fn().mockResolvedValue({
      handled: true,
      status: 200,
      body: "#EXTM3U",
    });

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    const service = createSourceMediaService(() => ({
      tabId: 17,
      url: "https://academy.example.test/courses/course-a/lessons/intro",
    }));

    await expect(
      service.fetchFromSourcePage(
        "https://cdn.example.test/stream.m3u8",
        "text",
      ),
    ).resolves.toMatchObject({ status: 200, body: "#EXTM3U" });

    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ sourceTabId: 17, responseType: "text" }),
    );
  });

  test("should use same-origin requests only when the caller allows them", async () => {
    const sendMessage = vi
      .fn()
      .mockResolvedValue({ handled: true, status: 200, body: "ok" });

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    const service = createSourceMediaService(() => ({
      tabId: 21,
      url: "https://academy.example.test/c/course-a/lessons/intro",
    }));

    await expect(
      service.fetchFromSourcePage(
        "https://academy.example.test/media/stream.m3u8",
        "text",
      ),
    ).resolves.toBeNull();

    await expect(
      service.fetchFromSourcePage(
        "https://academy.example.test/media/stream.m3u8",
        "text",
        true,
      ),
    ).resolves.toMatchObject({ body: "ok" });

    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  test("should reject an unsafe manifest address before sending a request", async () => {
    const sendMessage = vi.fn();

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    const service = createSourceMediaService(() => ({
      tabId: 17,
      url: "https://academy.example.test/courses/course-a/lessons/intro",
    }));

    await expect(
      service.fetchText("javascript:alert(1)", new AbortController().signal),
    ).rejects.toThrow("Unsafe manifest URL.");

    expect(sendMessage).not.toHaveBeenCalled();
  });
});
