import { afterEach, describe, expect, test, vi } from "vitest";
import { resolveApiTrackBunnyPlayer } from "../../../background/api-track-bunny-player.ts";

const videoId = "12345678-1234-1234-1234-123456789abc";
const mediaUrl = `https://b-cdn.net/${videoId}/playlist.m3u8`;

const topicUrl =
  "https://academy.example/courses/track/1/2/3/conteudos?capitulo=3&conteudo=4";

const playerUrl = `https://player.mediadelivery.net/embed/123/${videoId}`;

afterEach(() => vi.unstubAllGlobals());

describe("API Track Bunny player discovery", () => {
  test("reads the rendered player for the matching video", async () => {
    const executeScript = vi.fn(async () => [{ result: playerUrl }]);

    vi.stubGlobal("chrome", { scripting: { executeScript } });

    await expect(
      resolveApiTrackBunnyPlayer(mediaUrl, topicUrl, 7),
    ).resolves.toBe(playerUrl);

    expect(executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 7 },
        args: [topicUrl, videoId],
      }),
    );
  });

  test("leaves sidebar Tracks and unrelated media hosts unchanged", async () => {
    const executeScript = vi.fn();

    vi.stubGlobal("chrome", { scripting: { executeScript } });

    await expect(
      resolveApiTrackBunnyPlayer(
        mediaUrl,
        "https://community.example/c/track/sections/1/lessons/4",
        7,
      ),
    ).resolves.toBe("");

    await expect(
      resolveApiTrackBunnyPlayer(
        `https://media.example/${videoId}/playlist.m3u8`,
        topicUrl,
        7,
      ),
    ).resolves.toBe("");

    expect(executeScript).not.toHaveBeenCalled();
  });

  test("reads the player from an existing API Topic frame", async () => {
    const executeScript = vi.fn(async () => [{ result: playerUrl }]);

    vi.stubGlobal("chrome", { scripting: { executeScript } });

    await expect(
      resolveApiTrackBunnyPlayer(mediaUrl, topicUrl, 7, 12),
    ).resolves.toBe(playerUrl);

    expect(executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 7, frameIds: [12] },
        args: [videoId],
      }),
    );
  });
});
