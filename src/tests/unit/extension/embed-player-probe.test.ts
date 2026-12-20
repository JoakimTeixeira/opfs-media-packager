import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmbedPlayerProbe } from "../../../background/embed-player-probe.ts";
import type { ProbedStream } from "../../../background/types.ts";

const EXTENSION_ID = "abcdefghijklmnopqrstuvwxyzabcdef";
const SOURCE_URL = "https://training.example/c/course/sections/1/lessons/2";
const EMBED_URL = "https://player.vimeo.com/video/900001001?app_id=990001";
const HLS_URL = "https://media.example/video/900001001/playlist.m3u8";

function embedHtml(hlsUrl = HLS_URL, title = "Sample Lesson"): string {
  const config = JSON.stringify({
    request: {
      files: {
        hls: {
          default_cdn: "primary",
          cdns: { primary: { url: hlsUrl } },
        },
      },
      text_tracks: [],
    },
    video: { title },
  });

  return `<html><script>var config = ${config};</script></html>`;
}

function makeStream(url: string, sourceUrl: string): ProbedStream {
  return {
    key: url,
    url,
    host: new URL(url).host,
    title: "Track stream",
    sourceUrl,
    kind: "master",
    qualityOptions: [],
    subtitles: [],
    detectedAt: 0,
  };
}

function setupChromeStub(): void {
  vi.stubGlobal("chrome", {
    runtime: { id: EXTENSION_ID },
    declarativeNetRequest: {
      updateSessionRules: vi.fn().mockResolvedValue(undefined),
    },
  });
}

function createProbe(options: {
  readonly fetchPaceMs?: number;
  readonly waitMs?: (durationMs: number) => Promise<void>;
}) {
  return createEmbedPlayerProbe({
    authorizationRuleId: 910001,
    toMutableSessionRule: (rule, id) =>
      ({ ...rule, id }) as unknown as chrome.declarativeNetRequest.Rule,
    buildProbedStream: vi.fn(async (rawUrl, sourceUrl) =>
      makeStream(rawUrl, sourceUrl),
    ),
    resolveExtraSubtitleList: vi.fn(async () => []),
    fetchPaceMs: options.fetchPaceMs ?? 0,
    waitMs: options.waitMs ?? (async () => {}),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("embed player probe pacing and retries", () => {
  it("retries HTTP 429 honoring Retry-After and succeeds on 200", async () => {
    setupChromeStub();
    const waits: number[] = [];

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "2" },
        }),
      )
      .mockResolvedValueOnce(new Response(embedHtml(), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const probe = createProbe({
      waitMs: async (durationMs) => {
        waits.push(durationMs);
      },
    });

    const stream = await probe.resolveEmbedPlayerStream(EMBED_URL, SOURCE_URL);

    expect(stream?.url).toBe(HLS_URL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([2000]);
  });

  it("retries transient fetch rejections and HTTP 503 responses", async () => {
    setupChromeStub();
    const waits: number[] = [];

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("network error"))
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response(embedHtml(), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const probe = createProbe({
      waitMs: async (durationMs) => {
        waits.push(durationMs);
      },
    });

    const stream = await probe.resolveEmbedPlayerStream(EMBED_URL, SOURCE_URL);

    expect(stream?.url).toBe(HLS_URL);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([1000, 2000]);
  });

  it("does not retry non-retryable HTTP 404 responses", async () => {
    setupChromeStub();
    const waits: number[] = [];

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("not found", { status: 404 }));

    vi.stubGlobal("fetch", fetchMock);

    const probe = createProbe({
      waitMs: async (durationMs) => {
        waits.push(durationMs);
      },
    });

    const stream = await probe.resolveEmbedPlayerStream(EMBED_URL, SOURCE_URL);

    expect(stream).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });

  it("paces concurrent embed player fetches", async () => {
    setupChromeStub();
    const waits: number[] = [];

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(
        async () => new Response(embedHtml(), { status: 200 }),
      );

    vi.stubGlobal("fetch", fetchMock);

    const probe = createProbe({
      fetchPaceMs: 250,
      waitMs: async (durationMs) => {
        waits.push(durationMs);
      },
    });

    const [first, second] = await Promise.all([
      probe.resolveEmbedPlayerStream(EMBED_URL, SOURCE_URL),
      probe.resolveEmbedPlayerStream(
        "https://player.vimeo.com/video/900001002?app_id=990001",
        SOURCE_URL,
      ),
    ]);

    expect(first?.url).toBe(HLS_URL);
    expect(second?.url).toBe(HLS_URL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(0);
    expect(waits[0]).toBeLessThanOrEqual(250);
  });
});
