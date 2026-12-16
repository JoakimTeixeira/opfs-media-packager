import { describe, expect, it, vi } from "vitest";
import { createSegmentDownloader } from "../../../app/segment-download.ts";
import type { SegmentDownloaderDependencies } from "../../../app/segment-download-types.ts";

const segment = {
  uri: "https://media.example/segment.ts",
  range: null,
  sequence: 4,
};

const signal = () => new AbortController().signal;

function dependencies(
  overrides: Partial<SegmentDownloaderDependencies> = {},
): SegmentDownloaderDependencies {
  return {
    fetchFromSourcePage: vi.fn(async () => null),
    fetchDirectMedia: vi.fn(
      async () => new Response(new Uint8Array([1, 2, 3])),
    ),
    getSourcePage: () => ({ tabId: 7, url: "https://training.example/lesson" }),
    throwIfAborted: (requestSignal) => requestSignal.throwIfAborted(),
    bytesFromBase64: (value) =>
      Uint8Array.from(atob(value), (character) => character.charCodeAt(0)),
    isSameOriginUrl: (target, source) =>
      new URL(target).origin === new URL(source).origin,
    ...overrides,
  };
}

describe("segment downloads", () => {
  it("uses the source page response and preserves group order", async () => {
    const fetchFromSourcePage = vi.fn(async () => ({
      handled: true,
      status: 200,
      body: btoa("abc"),
    }));

    const services = dependencies({ fetchFromSourcePage });
    const downloader = createSegmentDownloader(services);

    const bytes = await downloader.fetchSegmentGroup(
      [segment, { ...segment, sequence: 5 }],
      signal(),
    );

    expect(bytes.map((part) => [...part])).toEqual([
      [97, 98, 99],
      [97, 98, 99],
    ]);

    expect(services.fetchDirectMedia).not.toHaveBeenCalled();
  });

  it("requests the specified byte range from direct media", async () => {
    const services = dependencies();
    const downloader = createSegmentDownloader(services);

    await expect(
      downloader.fetchSegment(
        {
          ...segment,
          range: { start: 5, end: 9, header: "bytes=5-9" },
        },
        signal(),
      ),
    ).resolves.toEqual(new Uint8Array([1, 2, 3]));

    expect(services.fetchDirectMedia).toHaveBeenCalledWith(
      segment.uri,
      expect.any(AbortSignal),
      { Range: "bytes=5-9" },
    );
  });

  it("rejects unsafe URLs and stops immediately on a missing segment", async () => {
    const services = dependencies({
      fetchFromSourcePage: async () => ({
        handled: true,
        status: 404,
        body: "",
      }),
    });

    const downloader = createSegmentDownloader(services);

    await expect(
      downloader.fetchSegment(
        { ...segment, uri: "javascript:alert(1)" },
        signal(),
      ),
    ).rejects.toThrow("Unsafe segment");

    await expect(downloader.fetchSegment(segment, signal())).rejects.toThrow(
      "Segment 4 failed after 1 attempts: HTTP 404",
    );
  });

  it("propagates cancellation before requesting a segment", async () => {
    const controller = new AbortController();

    controller.abort();
    const services = dependencies();

    await expect(
      createSegmentDownloader(services).fetchSegment(
        segment,
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(services.fetchFromSourcePage).not.toHaveBeenCalled();
  });

  it("retries a temporary failure and reports rate limits", async () => {
    vi.useFakeTimers();

    try {
      const fetchDirectMedia = vi
        .fn()
        .mockResolvedValueOnce(
          new Response("", { status: 429, headers: { "retry-after": "1" } }),
        )
        .mockResolvedValueOnce(new Response(new Uint8Array([9])));

      const backoff = vi.fn();

      const result = createSegmentDownloader(
        dependencies({ fetchDirectMedia }),
      ).fetchSegment(segment, signal(), backoff);

      await vi.runAllTimersAsync();
      await expect(result).resolves.toEqual(new Uint8Array([9]));
      expect(backoff).toHaveBeenCalledWith(429);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads a subtitle playlist and removes repeated WebVTT headers", async () => {
    const bodies = new Map([
      [
        "https://media.example/subtitles.m3u8",
        "#EXTM3U\n#EXTINF:2,\nfirst.vtt\n#EXTINF:2,\nsecond.vtt\n#EXT-X-ENDLIST",
      ],
      ["https://media.example/first.vtt", "WEBVTT\n\nFirst"],
      ["https://media.example/second.vtt", "WEBVTT\n\nSecond"],
    ]);

    const services = dependencies({
      fetchDirectMedia: async (url) => new Response(bodies.get(url)),
    });

    const text = await createSegmentDownloader(services).subtitleText(
      {
        url: "https://media.example/subtitles.m3u8",
        language: "en",
        label: "English",
      },
      signal(),
    );

    expect(text.match(/WEBVTT/g)).toHaveLength(1);
    expect(text).toContain("Second");
  });

  it("retries unauthorized subtitles through the same source page", async () => {
    const fetchFromSourcePage = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        handled: true,
        status: 200,
        body: btoa("WEBVTT\n\nHello"),
      });

    const services = dependencies({
      fetchFromSourcePage,
      fetchDirectMedia: async () => new Response("", { status: 403 }),
    });

    const text = await createSegmentDownloader(services).subtitleText(
      {
        url: "https://training.example/subtitles.vtt",
        language: "en",
        label: "English",
      },
      signal(),
    );

    expect(text).toContain("Hello");

    expect(fetchFromSourcePage).toHaveBeenLastCalledWith(
      "https://training.example/subtitles.vtt",
      "bytes",
      true,
    );
  });
});
