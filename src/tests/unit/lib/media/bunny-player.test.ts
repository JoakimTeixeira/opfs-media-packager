import { describe, expect, test } from "vitest";
import {
  normalizeEmbedPlayerUrl,
  parseEmbedPlayerConfig,
} from "../../../../lib/media/embed-player.ts";

const playerUrl =
  "https://player.mediadelivery.net/embed/123456/12345678-1234-1234-1234-123456789abc";

describe("Bunny embedded video metadata", () => {
  test("recognizes the player and preserves its playback parameters", () => {
    const url = `${playerUrl}?preload=true`;

    expect(normalizeEmbedPlayerUrl(url)).toBe(url);

    expect(
      normalizeEmbedPlayerUrl(url.replace("player.", "untrusted.")),
    ).toBeNull();

    expect(normalizeEmbedPlayerUrl(url.replace("https:", "http:"))).toBeNull();
  });

  test("reads caption tracks from the player and excludes thumbnail metadata", () => {
    const html = `
      <bunny-stream-video content-src="https://media.example/video/playlist.m3u8">
        <track kind="captions" label="English" srclang="en"
          src="https://media.example/video/captions/en.vtt?version=1&amp;format=vtt">
        <track kind="metadata" src="https://media.example/video/thumbnails.vtt">
      </bunny-stream-video>`;

    expect(parseEmbedPlayerConfig(html, playerUrl)).toMatchObject({
      hlsUrl: "https://media.example/video/playlist.m3u8",
      subtitles: [
        {
          url: "https://media.example/video/captions/en.vtt?version=1&format=vtt",
          language: "en",
          label: "English",
        },
      ],
    });

    expect(
      parseEmbedPlayerConfig(html, "https://player.vimeo.com/video/123"),
    ).toBeNull();
  });

  test("rejects unsafe caption URLs and resolves relative player resources", () => {
    const html = `
      <bunny-stream-video content-src="/video/playlist.m3u8">
        <track kind='subtitles' srclang='en' src='/captions/en.vtt'>
        <track kind='captions' src='javascript:alert(1)'>
      </bunny-stream-video>`;

    expect(parseEmbedPlayerConfig(html, playerUrl)?.subtitles).toEqual([
      {
        url: "https://player.mediadelivery.net/captions/en.vtt",
        language: "en",
        label: "en",
      },
    ]);
  });

  test("rejects missing or malformed player sources and deduplicates captions", () => {
    expect(parseEmbedPlayerConfig("<div></div>", playerUrl)).toBeNull();

    expect(
      parseEmbedPlayerConfig(
        '<bunny-stream-video content-src="http://[">',
        playerUrl,
      ),
    ).toBeNull();

    expect(
      parseEmbedPlayerConfig(
        '<bunny-stream-video content-src="/video.mp4">',
        playerUrl,
      ),
    ).toBeNull();

    const html = `
      <bunny-stream-video content-src="/video.m3u8">
        <track kind="captions" src="/captions/en.vtt">
        <track kind="captions" src="/captions/en.vtt">
      </bunny-stream-video>`;

    expect(parseEmbedPlayerConfig(html, playerUrl)?.subtitles).toEqual([
      {
        url: "https://player.mediadelivery.net/captions/en.vtt",
        language: "",
        label: "Subtitle",
      },
    ]);
  });
});
