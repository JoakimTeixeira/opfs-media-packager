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
});
