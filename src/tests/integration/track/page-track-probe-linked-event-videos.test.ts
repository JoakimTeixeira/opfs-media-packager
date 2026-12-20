import { test, assert } from "vitest";
import { fromVmRealm } from "./__mocks__/page-track-probe-environment.ts";
import { createProbeSandbox } from "./__mocks__/page-track-probe-sandbox.ts";

test("keeps probing 1-hop supplementary event links on lessons that already have a primary HLS video and detects direct MP4 event streams", async () => {
  const live1Url = "https://training.example/c/community-events/session-alpha";

  const live2Url = "https://training.example/c/community-events/session-beta";

  const topicPayload = {
    id: 5002,
    name: "O que vai ser construido",
    featured_media: {
      hls_url: "https://media.example.net/main-5002/hls/playlist.m3u8",
      webvtt_file_url: "https://training.example/media_transcripts/607349.vtt",
    },
    rich_text_body: {
      body: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Lives onde discutimos:" }],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: "Live 1",
                        marks: [{ type: "link", attrs: { href: live1Url } }],
                      },
                    ],
                  },
                ],
              },
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: "Live 2",
                        marks: [{ type: "link", attrs: { href: live2Url } }],
                      },
                    ],
                  },
                ],
              },
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: "Proxima aula",
                        marks: [
                          {
                            type: "link",
                            attrs: {
                              href: "https://training.example/c/sample-course/sections/301/lessons/999999",
                            },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "Conteúdos relacionados" }],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Related post",
                marks: [
                  {
                    type: "link",
                    attrs: {
                      href: "https://training.example/c/community-events/related-post",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  };

  const sandbox = createProbeSandbox({
    pageUrl:
      "https://training.example/c/sample-course/sections/301/lessons/5001",
    fetchImpl: async (url) => {
      const target = String(url);

      if (target.endsWith("/api/sections/301/lessons/5001")) {
        return new Response(
          JSON.stringify({
            id: 5001,
            media: { hls_url: "https://media.example.net/5001/master.m3u8" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.endsWith("/api/sections/301/lessons/5002")) {
        return new Response(JSON.stringify(topicPayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      return new Response("Not Found", { status: 404 });
    },
  });

  await sandbox.windowObj.fetch(
    "https://training.example/api/sections/301/lessons/5001",
  );

  await new Promise<void>((resolve) => setTimeout(resolve, 30));

  const result = await sandbox.runBatchProbe([
    {
      topicIndex: 0,
      id: "5002",
      title: "1.1 O que vai ser construido",
      url: "https://training.example/c/sample-course/sections/301/lessons/5002",
    },
  ]);

  assert.deepStrictEqual(fromVmRealm(result.unresolvedIndices), [0]);

  assert.deepStrictEqual(fromVmRealm(result.unresolvedLinkLists["0"]), [
    live1Url,
    live2Url,
  ]);

  const partial = result.partialTopics.get(0);

  assert.ok(partial);

  assert.strictEqual(
    partial.mediaUrl,
    "https://media.example.net/main-5002/hls/playlist.m3u8",
  );

  assert.deepStrictEqual(
    fromVmRealm((partial.subtitles || []).map((track) => track.url)),
    ["https://training.example/media_transcripts/607349.vtt"],
  );

  assert.ok(partial.documents?.markdown.includes(live1Url));

  // Event post & media_settings endpoints with direct MP4 variants emit course-stream.
  const eventSandbox = createProbeSandbox({
    pageUrl: live1Url,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          id: 6718622,
          video_variants: {
            hls: null,
            original: "https://assets.example.net/live-event-1.mp4",
          },
          blob_url: "https://assets.example.net/live-event-1.mp4",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });

  await eventSandbox.windowObj.fetch(
    "https://training.example/internal_api/media_settings/blob-event-1",
  );

  await eventSandbox.waitForMessages("track-stream");

  const directStreamPost = eventSandbox.postedMessages.find(
    (entry) =>
      (entry.data as { readonly type?: string })?.type === "track-stream",
  );

  assert.ok(directStreamPost);

  assert.strictEqual(
    (
      directStreamPost.data as {
        readonly stream?: { readonly mediaUrl?: string };
      }
    ).stream?.mediaUrl,
    "https://assets.example.net/live-event-1.mp4",
  );
});

test("resolves supplementary HTML video links in Tier 1 without falling back to Tier 1.5 and caches duplicate links", async () => {
  const sharedUrl = "https://training.example/c/weekly-sessions/shared-talk";
  const secondUrl = "https://training.example/c/weekly-sessions/second-talk";
  const fetchCounts = new Map<string, number>();

  const buildTopicPayload = (id: number, title: string, links: string[]) => ({
    id,
    name: title,
    featured_media: {
      url: `https://media.example.net/main-${id}/hls/playlist.m3u8`,
    },
    rich_text_body: {
      body: {
        type: "doc",
        content: links.map((href) => ({
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Session link",
              marks: [{ type: "link", attrs: { href } }],
            },
          ],
        })),
      },
    },
  });

  const sandbox = createProbeSandbox({
    pageUrl:
      "https://training.example/c/sample-course/sections/301/lessons/5001",
    fetchImpl: async (url) => {
      const target = String(url);

      fetchCounts.set(target, (fetchCounts.get(target) || 0) + 1);

      if (target.endsWith("/api/sections/301/lessons/5001")) {
        return new Response(
          JSON.stringify({
            id: 5001,
            media: { hls_url: "https://media.example.net/5001/master.m3u8" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.endsWith("/api/sections/301/lessons/5002")) {
        return new Response(
          JSON.stringify(
            buildTopicPayload(5002, "1.2 Topic One", [sharedUrl, secondUrl]),
          ),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.endsWith("/api/sections/301/lessons/5003")) {
        return new Response(
          JSON.stringify(buildTopicPayload(5003, "1.3 Topic Two", [sharedUrl])),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target === sharedUrl) {
        return new Response(
          '<title>Shared Talk</title><video src="https://media.example.net/shared/playlist.m3u8"></video>',
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }

      if (target === secondUrl) {
        return new Response(
          '<title>Second Talk</title><video src="https://media.example.net/second/playlist.m3u8"></video>',
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }

      return new Response("Not Found", { status: 404 });
    },
  });

  await sandbox.windowObj.fetch(
    "https://training.example/api/sections/301/lessons/5001",
  );

  await new Promise<void>((resolve) => setTimeout(resolve, 30));

  const result = await sandbox.runBatchProbe([
    {
      topicIndex: 0,
      id: "5002",
      title: "1.2 Topic One",
      url: "https://training.example/c/sample-course/sections/301/lessons/5002",
    },
    {
      topicIndex: 1,
      id: "5003",
      title: "1.3 Topic Two",
      url: "https://training.example/c/sample-course/sections/301/lessons/5003",
    },
  ]);

  assert.deepStrictEqual(fromVmRealm(result.unresolvedIndices), []);
  assert.strictEqual(fetchCounts.get(sharedUrl), 1);
  assert.strictEqual(fetchCounts.get(secondUrl), 1);

  const firstDiscovered = result.discovered.get(0) as
    | {
        readonly supplementaryStreams?: readonly {
          readonly mediaUrl?: string;
        }[];
      }
    | undefined;

  const secondDiscovered = result.discovered.get(1) as
    | {
        readonly supplementaryStreams?: readonly {
          readonly mediaUrl?: string;
        }[];
      }
    | undefined;

  assert.deepStrictEqual(
    fromVmRealm(
      (firstDiscovered?.supplementaryStreams || []).map(
        (stream) => stream.mediaUrl,
      ),
    ),
    [
      "https://media.example.net/shared/playlist.m3u8",
      "https://media.example.net/second/playlist.m3u8",
    ],
  );

  assert.deepStrictEqual(
    fromVmRealm(
      (secondDiscovered?.supplementaryStreams || []).map(
        (stream) => stream.mediaUrl,
      ),
    ),
    ["https://media.example.net/shared/playlist.m3u8"],
  );
});
