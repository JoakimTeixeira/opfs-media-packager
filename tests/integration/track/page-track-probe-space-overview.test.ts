import type { ExternalValue } from "../../../lib/security/external-values.ts";
import { test, assert } from "vitest";
import { fromVmRealm } from "./__mocks__/page-track-probe-environment.ts";
import { createProbeSandbox } from "./__mocks__/page-track-probe-sandbox.ts";

test("should publish outline from track overview /c/<slug> pages, synthesize topic requests, and skip video-only markdown for downloadable embeds", async () => {
  const spaceOverviewUrl = "https://training.example/c/immersion-track/";

  const shareUrl =
    "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba";

  const spacePayload = {
    id: 9501,
    name: "Immersion Track",
    slug: "immersion-track",
    course_sections: [
      {
        id: 800,
        name: "Recorded Sessions",
        lessons: [
          { id: 3001, name: "Session One", content_kind: "lesson" },
          { id: 3002, name: "Session Two", content_kind: "lesson" },
        ],
      },
    ],
  };

  const sandbox = createProbeSandbox({
    pageUrl: spaceOverviewUrl,
    fetchImpl: async (url) => {
      const target = String(url);

      if (target.includes("/internal_api/spaces/9501")) {
        return new Response(JSON.stringify(spacePayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (
        target.includes("/internal_api/courses/9501/sections/800/lessons/3001")
      ) {
        return new Response(
          JSON.stringify({
            id: 3001,
            name: "Session One",
            featured_media_embed: {
              embed_type: "video",
              title: "Session One Video",
              content: `${shareUrl}?share=copy`,
              html: `<iframe src="https://iframely.net/api/iframe?url=${encodeURIComponent(shareUrl)}&key=sample-key"></iframe>`,
            },
            serialized_rich_text_body: null,
            rich_text_body: {},
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.includes("/lessons/3001/files")) {
        return new Response(JSON.stringify({ page: 1, records: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      return new Response("Not found", { status: 404 });
    },
  });

  await sandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/9501",
  );

  await new Promise((resolve) => setTimeout(resolve, 20));

  const posted = sandbox.postedMessages.map(
    (entry) => fromVmRealm(entry.data) as Record<string, ExternalValue>,
  );

  const outlineMessage = posted.find(
    (entry) => entry.type === "track-outline",
  ) as
    | { readonly outline?: { readonly topics: readonly ExternalValue[] } }
    | undefined;

  assert.strictEqual(outlineMessage?.outline?.topics.length, 2);

  // Batch probe works straight from /c/<slug> without a prior topic API observation.
  const batch = await sandbox.runBatchProbe([
    {
      topicIndex: 0,
      id: "3001",
      title: "1.1 Session One",
      sectionTitle: "Recorded Sessions",
      url: "https://training.example/c/immersion-track/sections/800/lessons/3001",
    },
  ]);

  assert.strictEqual(batch.unresolvedIndices.length, 0);

  const probed = fromVmRealm(batch.discovered.get(0)) as {
    readonly embedUrl?: string;
    readonly documents?: ExternalValue;
  };

  assert.strictEqual(
    probed?.embedUrl,
    `https://iframely.net/api/iframe?url=${encodeURIComponent(shareUrl)}&key=sample-key`,
  );

  // Downloadable video embeds without rich-text body must not emit video-only .md notes.
  assert.strictEqual(probed?.documents, undefined);
});

test("should capture spaceId without course_sections, read serialized_rich_text_body, filter chapter VTTs, and avoid cross-track topic API calls", async () => {
  const spaceOverviewUrl = "https://training.example/c/enterprise-track/";
  const requestedUrls: string[] = [];

  const sandbox = createProbeSandbox({
    pageUrl: spaceOverviewUrl,
    fetchImpl: async (url) => {
      const target = String(url);

      requestedUrls.push(target);

      if (target.includes("/internal_api/spaces/9602")) {
        return new Response(
          JSON.stringify({
            id: 9602,
            name: "Enterprise Track",
            slug: "enterprise-track",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (
        target.includes("/internal_api/courses/9602/sections/850/lessons/3501")
      ) {
        return new Response(
          JSON.stringify({
            id: 3501,
            name: "Architecture Overview",
            featured_media: {
              hls_url: "https://cdn.example/video-3501/hls/playlist.m3u8",
              tracks: [
                {
                  url: "https://cdn.example/video-3501/mosaic.vtt",
                  label: "Thumbnails",
                },
                {
                  url: "https://training.example/media_chapters/token-9602.vtt",
                  label: "Chapters",
                },
                {
                  url: "https://training.example/media_transcripts/9602.vtt",
                  language: "en",
                },
              ],
            },
            rich_text_body: {},
            serialized_rich_text_body: {
              body: {
                type: "doc",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      { type: "text", text: "Read the notes and watch " },
                      {
                        type: "text",
                        text: "reference video",
                        marks: [
                          {
                            type: "link",
                            attrs: {
                              href: "https://www.youtube.com/watch?v=vid11111111",
                            },
                          },
                        ],
                      },
                      { type: "text", text: " plus " },
                      { type: "entity", attrs: { sgid: "sgid-note-01" } },
                    ],
                  },
                ],
              },
              sgids_to_object_map: {
                "sgid-note-01": {
                  name: "Companion Guide",
                  url: "https://docs.example/companion-guide",
                },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (
        target.includes("/internal_api/courses/9602/sections/850/lessons/3502")
      ) {
        return new Response(
          JSON.stringify({
            id: 3502,
            name: "Linked Topic in Another Track",
            rich_text_body: {},
            serialized_rich_text_body: {
              body: {
                type: "doc",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: "Watch the linked topic",
                        marks: [
                          {
                            type: "link",
                            attrs: {
                              href: "https://training.example/c/other-track/sections/700/lessons/7001",
                            },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.includes("/lessons/") && target.includes("/files")) {
        return new Response(JSON.stringify({ page: 1, records: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (
        target ===
        "https://training.example/c/other-track/sections/700/lessons/7001"
      ) {
        return new Response(
          "<html><head><title>Linked Topic</title></head><body><script>window.__STREAM__='https://cdn.example/video-7001/hls/playlist.m3u8';</script></body></html>",
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }

      return new Response("Not found", { status: 404 });
    },
  });

  await sandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/9602",
  );

  await new Promise((resolve) => setTimeout(resolve, 20));

  const batch = await sandbox.runBatchProbe([
    {
      topicIndex: 0,
      id: "3501",
      title: "1.1 Architecture Overview",
      sectionTitle: "Core",
      url: "https://training.example/c/enterprise-track/sections/850/lessons/3501",
    },
    {
      topicIndex: 1,
      id: "3502",
      title: "1.2 Linked Topic in Another Track",
      sectionTitle: "Core",
      url: "https://training.example/c/enterprise-track/sections/850/lessons/3502",
    },
  ]);

  assert.strictEqual(batch.unresolvedIndices.length, 0);

  const primaryStream = fromVmRealm(batch.discovered.get(0)) as {
    readonly mediaUrl?: string;
    readonly subtitles?: readonly { readonly url: string }[];
    readonly documents?: { readonly markdown?: string };
  };

  assert.strictEqual(
    primaryStream.mediaUrl,
    "https://cdn.example/video-3501/hls/playlist.m3u8",
  );

  assert.deepStrictEqual(
    primaryStream.subtitles?.map((track) => track.url),
    ["https://training.example/media_transcripts/9602.vtt"],
  );

  assert.ok(primaryStream.documents?.markdown?.includes("Companion Guide"));

  assert.ok(
    primaryStream.documents?.markdown?.includes(
      "https://www.youtube.com/watch?v=vid11111111",
    ),
  );

  assert.strictEqual(batch.discovered.get(1), null);

  assert.strictEqual(
    requestedUrls.includes(
      "https://training.example/c/other-track/sections/700/lessons/7001",
    ),
    false,
  );

  assert.strictEqual(
    requestedUrls.some((url) =>
      url.includes("/internal_api/courses/9602/sections/700/lessons/7001"),
    ),
    false,
  );
});
