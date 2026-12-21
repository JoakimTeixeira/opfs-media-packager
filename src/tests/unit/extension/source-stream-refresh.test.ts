import { describe, expect, it, vi } from "vitest";
import { createSourceStreamRefresher } from "../../../background/source-stream-refresh.ts";
import type { ProbedStream } from "../../../background/types.ts";

function makeStream(url: string, embedUrl?: string): ProbedStream {
  return {
    key: `key:${url}`,
    url,
    host: "cdn.example",
    title: "Topic Video",
    sourceUrl: "https://training.example/c/geo/sections/1/lessons/1",
    ...(embedUrl ? { embedUrl } : {}),
    kind: "master",
    qualityOptions: [],
    subtitles: [],
    detectedAt: 0,
  };
}

describe("source stream refresh", () => {
  it("refreshes directly via embedUrl when available", async () => {
    const fresh = makeStream(
      "https://cdn.example/fresh.m3u8",
      "https://player.vimeo.com/video/12345678",
    );

    const resolveEmbedPlayerStream = vi.fn(async () => fresh);
    const buildProbedStream = vi.fn(async () => null);
    const fetchImpl = vi.fn(async () => new Response("unused"));

    const { refreshStreamFromSource } = createSourceStreamRefresher({
      resolveEmbedPlayerStream,
      buildProbedStream,
      mediaAuthorizationRuleId: 10,
      fetchImpl,
    });

    const result = await refreshStreamFromSource({
      embedUrl: "https://player.vimeo.com/video/12345678",
      sourceUrl: "https://training.example/c/geo/sections/1/lessons/1",
      title: "Topic",
      sourceTabId: 2,
    });

    expect(result).toBe(fresh);
    expect(resolveEmbedPlayerStream).toHaveBeenCalledOnce();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("recovers a nested embed player URL from sourceUrl HTML when embedUrl is missing", async () => {
    const fresh = makeStream(
      "https://cdn.example/nested.m3u8",
      "https://player.vimeo.com/video/98765432",
    );

    const resolveEmbedPlayerStream = vi.fn(async () => fresh);
    const buildProbedStream = vi.fn(async () => null);

    const fetchImpl = vi.fn(
      async () =>
        new Response(
          '<iframe src="https://player.vimeo.com/video/98765432?app_id=1"></iframe>',
          { status: 200 },
        ),
    );

    const { refreshStreamFromSource } = createSourceStreamRefresher({
      resolveEmbedPlayerStream,
      buildProbedStream,
      mediaAuthorizationRuleId: 10,
      fetchImpl,
    });

    const result = await refreshStreamFromSource({
      embedUrl: "",
      sourceUrl: "https://training.example/c/geo/sections/1/lessons/1",
      title: "Topic",
      sourceTabId: null,
    });

    expect(result).toBe(fresh);
    expect(resolveEmbedPlayerStream).toHaveBeenCalledOnce();
  });

  it("falls back to the topic API endpoint for embedded players and direct HLS URLs", async () => {
    const embedStream = makeStream(
      "https://cdn.example/api-embed.m3u8",
      "https://player.vimeo.com/video/55555555",
    );

    const hlsStream = makeStream("https://cdn.example/direct-hls.m3u8");
    const resolveEmbedPlayerStream = vi.fn(async () => embedStream);
    const buildProbedStream = vi.fn(async () => hlsStream);

    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input);

      if (target.includes("/internal_api/courses/99/sections/1/lessons/1")) {
        return new Response(
          JSON.stringify({
            featured_media_embed: {
              html: '<iframe src="https://player.vimeo.com/video/55555555"></iframe>',
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.includes("/internal_api/courses/99/sections/1/lessons/2")) {
        return new Response(
          JSON.stringify({
            playback_url: "https://cdn.example/direct-hls.m3u8",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response('<script>{"space_id":99}</script>', { status: 200 });
    });

    const { refreshStreamFromSource } = createSourceStreamRefresher({
      resolveEmbedPlayerStream,
      buildProbedStream,
      mediaAuthorizationRuleId: 10,
      fetchImpl,
    });

    expect(
      await refreshStreamFromSource({
        embedUrl: "",
        sourceUrl: "https://training.example/c/geo/sections/1/lessons/1",
        title: "Embed Topic",
        sourceTabId: 3,
      }),
    ).toBe(embedStream);

    expect(
      await refreshStreamFromSource({
        embedUrl: "",
        sourceUrl: "https://training.example/c/geo/sections/1/lessons/2",
        title: "HLS Topic",
        sourceTabId: 3,
      }),
    ).toBe(hlsStream);

    expect(buildProbedStream).toHaveBeenCalledWith(
      "https://cdn.example/direct-hls.m3u8",
      "https://training.example/c/geo/sections/1/lessons/2",
      [],
      10,
      "HLS Topic",
      3,
    );
  });

  it("returns null for unsafe URLs, failed fetches, or empty payloads", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 404 }));

    const { refreshStreamFromSource } = createSourceStreamRefresher({
      resolveEmbedPlayerStream: vi.fn(async () => null),
      buildProbedStream: vi.fn(async () => null),
      mediaAuthorizationRuleId: 10,
      fetchImpl,
    });

    expect(
      await refreshStreamFromSource({
        embedUrl: "",
        sourceUrl: "javascript:alert(1)",
        title: "Unsafe",
        sourceTabId: null,
      }),
    ).toBeNull();

    expect(
      await refreshStreamFromSource({
        embedUrl: "",
        sourceUrl: "https://training.example/c/geo/sections/1/lessons/1",
        title: "Missing",
        sourceTabId: null,
      }),
    ).toBeNull();
  });

  it("escalates to topic rescan only after lightweight paths fail, or immediately on forceRescan", async () => {
    const rescanned = makeStream("https://cdn.example/rescanned.m3u8");
    const resolveEmbedPlayerStream = vi.fn(async () => null);
    const buildProbedStream = vi.fn(async () => null);
    const rescanTopicStream = vi.fn(async () => rescanned);
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 404 }));

    const trackTopic = {
      id: "topic-7",
      url: "https://training.example/c/geo/sections/2/lessons/7",
      fileTitle: "2.7 Topic",
      folderPath: ["2. Section"],
    };

    const { refreshStreamFromSource } = createSourceStreamRefresher({
      resolveEmbedPlayerStream,
      buildProbedStream,
      mediaAuthorizationRuleId: 10,
      rescanTopicStream,
      fetchImpl,
    });

    expect(
      await refreshStreamFromSource({
        embedUrl: "https://player.vimeo.com/video/12345678",
        sourceUrl: trackTopic.url,
        title: "2.7 Topic",
        sourceTabId: 5,
        trackUrl: "https://training.example/c/geo/sections/1/lessons/1",
        trackTopic,
      }),
    ).toBe(rescanned);

    expect(resolveEmbedPlayerStream).toHaveBeenCalledOnce();
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(rescanTopicStream).toHaveBeenCalledOnce();

    resolveEmbedPlayerStream.mockClear();
    fetchImpl.mockClear();
    rescanTopicStream.mockClear();

    expect(
      await refreshStreamFromSource({
        embedUrl: "https://player.vimeo.com/video/12345678",
        sourceUrl: trackTopic.url,
        title: "2.7 Topic",
        sourceTabId: 5,
        trackUrl: "https://training.example/c/geo/sections/1/lessons/1",
        trackTopic,
        forceRescan: true,
      }),
    ).toBe(rescanned);

    expect(resolveEmbedPlayerStream).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(rescanTopicStream).toHaveBeenCalledOnce();
  });

  it("skips topic rescan when lightweight refresh succeeds or trackTopic is absent", async () => {
    const fresh = makeStream("https://cdn.example/fresh.m3u8");
    const rescanTopicStream = vi.fn(async () => null);

    const { refreshStreamFromSource } = createSourceStreamRefresher({
      resolveEmbedPlayerStream: vi.fn(async () => fresh),
      buildProbedStream: vi.fn(async () => null),
      mediaAuthorizationRuleId: 10,
      rescanTopicStream,
      fetchImpl: vi.fn(async () => new Response("nope", { status: 404 })),
    });

    expect(
      await refreshStreamFromSource({
        embedUrl: "https://player.vimeo.com/video/12345678",
        sourceUrl: "https://training.example/c/geo/sections/1/lessons/1",
        title: "Topic",
        sourceTabId: null,
        trackTopic: {
          id: "topic-1",
          url: "https://training.example/c/geo/sections/1/lessons/1",
          fileTitle: "Topic",
          folderPath: [],
        },
      }),
    ).toBe(fresh);

    expect(rescanTopicStream).not.toHaveBeenCalled();

    expect(
      await refreshStreamFromSource({
        embedUrl: "",
        sourceUrl: "https://training.example/c/geo/sections/1/lessons/1",
        title: "Topic",
        sourceTabId: null,
        forceRescan: true,
      }),
    ).toBeNull();

    expect(rescanTopicStream).not.toHaveBeenCalled();
  });
});
