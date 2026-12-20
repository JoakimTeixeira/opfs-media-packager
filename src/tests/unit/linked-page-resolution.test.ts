// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createLinkedPageResolver } from "../../page-track-probe/linked-page-resolver.ts";
import {
  cleanLinkedPageTitle,
  extractLinkedUrlsFromJson,
  extractLinkedUrlsFromText,
  extractTitleFromHtml,
  scoreManifestUrl,
} from "../../page-track-probe/link-extraction.ts";
import { extractMediaFromJson } from "../../page-track-probe/media-extraction.ts";

describe("linked page discovery", () => {
  it("extracts safe related links while ignoring navigation and author fields", () => {
    const current =
      "https://training.example/c/course/sections/one/lessons/first";

    const related =
      "https://training.example/c/course/sections/one/lessons/second";

    const result = extractLinkedUrlsFromJson(
      {
        next_lesson_url:
          "https://training.example/c/course/sections/one/lessons/next",
        author: { url: "https://training.example/c/people/profile" },
        body: [{ html: `<a href="${related}">Related</a>` }],
      },
      current,
    );

    expect(result).toEqual([related]);

    expect(extractLinkedUrlsFromText("javascript:alert(1)", current)).toEqual(
      [],
    );
  });

  it("prefers social titles and cleans markup and escaped entities", () => {
    expect(
      extractTitleFromHtml(
        '<meta property="og:title" content="A &amp; B"><h1>Other</h1>',
      ),
    ).toBe("A & B");

    expect(extractTitleFromHtml("<h1>Lesson <b>One</b></h1>")).toBe(
      "Lesson One",
    );

    expect(extractTitleFromHtml("<title>Lesson Two</title>")).toBe(
      "Lesson Two",
    );

    expect(cleanLinkedPageTitle("  <b>Lesson</b>  ")).toBe("Lesson");
  });

  it("prefers a master playlist and deduplicates subtitles from nested records", () => {
    const result = extractMediaFromJson({
      video_url: "https://media.example/video.mp4",
      playback: [
        "https://media.example/hls/720p/playlist.m3u8",
        "https://media.example/hls/master.m3u8",
      ],
      subtitles: [{ url: "https://media.example/en.vtt", language: "en" }],
      duplicate: "https://media.example/en.vtt",
    });

    expect(result.mediaUrl).toBe("https://media.example/hls/master.m3u8");

    expect(result.subtitles.map((track) => track.url)).toEqual([
      "https://media.example/en.vtt",
    ]);

    expect(scoreManifestUrl(result.mediaUrl)).toBeGreaterThan(
      scoreManifestUrl("https://media.example/hls/720p/playlist.m3u8"),
    );
  });

  it("resolves a same-origin page and preserves its subtitle and title", async () => {
    const fetchOriginResponseWithBackoff = vi.fn(async () => ({
      response: new Response(
        '<title>Related lesson</title><video src="https://media.example/hls/master.m3u8"></video><track src="https://media.example/en.vtt">',
      ),
      status: 200,
      rateLimited: false,
    }));

    const resolver = createLinkedPageResolver({
      effectiveGenericTopicTemplate: () => null,
      fetchOriginResponseWithBackoff,
    });

    const url = new URL(
      "/c/course/sections/one/lessons/second",
      location.origin,
    ).href;

    const result = await resolver.resolveLinkedVideoHeadless([url]);

    expect(result.stream).toMatchObject({
      mediaUrl: "https://media.example/hls/master.m3u8",
      linkedTitle: "Related lesson",
      sourceUrl: url,
      subtitles: [{ url: "https://media.example/en.vtt" }],
    });

    expect(fetchOriginResponseWithBackoff).toHaveBeenCalledOnce();
  });

  it("stops on rate limits and avoids fetching pages from another origin", async () => {
    const fetchOriginResponseWithBackoff = vi.fn(async () => ({
      response: null,
      status: 429,
      rateLimited: true,
    }));

    const resolver = createLinkedPageResolver({
      effectiveGenericTopicTemplate: () => null,
      fetchOriginResponseWithBackoff,
    });

    const url = new URL(
      "/c/course/sections/one/lessons/second",
      location.origin,
    ).href;

    expect(
      await resolver.resolveLinkedVideoHeadless([
        "https://other.example/lesson",
      ]),
    ).toMatchObject({ stream: null, rateLimited: false });

    expect(fetchOriginResponseWithBackoff).not.toHaveBeenCalled();

    expect(await resolver.resolveLinkedVideoHeadless([url])).toMatchObject({
      stream: null,
      rateLimited: true,
    });
  });

  it("substitutes topic and section identifiers and handles invalid API responses", async () => {
    const fetchOriginResponseWithBackoff = vi.fn(async () => ({
      response: new Response("invalid JSON"),
      status: 200,
      rateLimited: false,
    }));

    const resolver = createLinkedPageResolver({
      effectiveGenericTopicTemplate: () => null,
      fetchOriginResponseWithBackoff,
    });

    const result = await resolver.fetchGenericTopicPayload(
      {
        url: "https://training.example/api/sections/old-section/topics/old-topic",
        topicId: "old-topic",
        sectionId: "old-section",
        headers: {},
        withCredentials: false,
      },
      "new topic",
      "new section",
    );

    expect(result).toEqual({ payload: null, rateLimited: false });

    expect(fetchOriginResponseWithBackoff).toHaveBeenCalledWith(
      "https://training.example/api/sections/new%20section/topics/new%20topic",
      expect.objectContaining({ credentials: "same-origin" }),
    );
  });

  it("resolves supplementary HTML links, caches duplicate URLs, and keeps unresolved links", async () => {
    const firstUrl = new URL(
      "/c/weekly-sessions/session-alpha",
      location.origin,
    ).href;

    const secondUrl = new URL(
      "/c/weekly-sessions/session-beta",
      location.origin,
    ).href;

    const missingUrl = new URL(
      "/c/weekly-sessions/session-missing",
      location.origin,
    ).href;

    const fetchOriginResponseWithBackoff = vi.fn(async (targetUrl: string) => {
      if (targetUrl === firstUrl) {
        return {
          response: new Response(
            '<title>Session Alpha</title><video src="https://media.example/alpha/hls/playlist.m3u8"></video>',
          ),
          status: 200,
          rateLimited: false,
        };
      }

      if (targetUrl === secondUrl) {
        return {
          response: new Response(
            '<title>Session Beta</title><video src="https://media.example/beta/hls/playlist.m3u8"></video>',
          ),
          status: 200,
          rateLimited: false,
        };
      }

      return { response: null, status: 404, rateLimited: false };
    });

    const resolver = createLinkedPageResolver({
      effectiveGenericTopicTemplate: () => null,
      fetchOriginResponseWithBackoff,
    });

    const firstPass = await resolver.resolveSupplementaryLinksHeadless([
      firstUrl,
      secondUrl,
      firstUrl,
      missingUrl,
    ]);

    expect(firstPass.rateLimited).toBe(false);
    expect(firstPass.unresolvedUrls).toEqual([missingUrl]);

    expect(firstPass.streams.map((stream) => stream.mediaUrl)).toEqual([
      "https://media.example/alpha/hls/playlist.m3u8",
      "https://media.example/beta/hls/playlist.m3u8",
    ]);

    expect(fetchOriginResponseWithBackoff).toHaveBeenCalledTimes(3);

    const secondPass = await resolver.resolveSupplementaryLinksHeadless([
      firstUrl,
      missingUrl,
    ]);

    expect(secondPass.streams.map((stream) => stream.mediaUrl)).toEqual([
      "https://media.example/alpha/hls/playlist.m3u8",
    ]);

    expect(secondPass.unresolvedUrls).toEqual([missingUrl]);
    expect(fetchOriginResponseWithBackoff).toHaveBeenCalledTimes(3);
  });
});
