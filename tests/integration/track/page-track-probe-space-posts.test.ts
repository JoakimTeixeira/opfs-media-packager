import { test, assert } from "vitest";
import { fromVmRealm } from "./__mocks__/page-track-probe-environment.ts";
import { createProbeSandbox } from "./__mocks__/page-track-probe-sandbox.ts";

test("should paginate past events, probe inline and full event posts, filter chapter VTTs, and resolve video-less events cleanly", async () => {
  const eventsUrl =
    "https://training.example/c/community-events?pastEvents=true&sort=desc&iframe=false";

  const requestedUrls: string[] = [];

  const sandbox = createProbeSandbox({
    pageUrl: eventsUrl,
    fetchImpl: async (url) => {
      const target = String(url);

      requestedUrls.push(target);

      if (target.includes("/internal_api/spaces/6801/posts?")) {
        const parsedTarget = new URL(target);

        if (parsedTarget.searchParams.get("only_pinned") === "true") {
          return new Response(
            JSON.stringify({
              page: 1,
              per_page: 50,
              has_next_page: false,
              records: [
                {
                  id: 9900,
                  slug: "pinned-sidebar-notice",
                  name: "Pinned Sidebar Notice",
                  type: "Posts::Event",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }

        const pageNumber = parsedTarget.searchParams.get("page") || "1";

        if (pageNumber === "1") {
          return new Response(
            JSON.stringify({
              page: 1,
              per_page: 2,
              has_next_page: true,
              records: [
                {
                  id: 6811,
                  slug: "inline-recorded-event",
                  name: "Inline Recorded Event",
                  type: "Posts::Event",
                  tiptap_body: {
                    body: {
                      type: "doc",
                      content: [
                        {
                          type: "paragraph",
                          content: [{ type: "text", text: "Event notes." }],
                        },
                      ],
                    },
                  },
                  featured_media: {
                    hls_url:
                      "https://cdn.example/events-6811/hls/playlist.m3u8",
                    tracks: [
                      {
                        url: "https://training.example/media_chapters/token-6811.vtt",
                        label: "Chapters",
                      },
                      {
                        url: "https://training.example/media_transcripts/6811.vtt",
                        language: "en",
                      },
                    ],
                  },
                },
                {
                  id: 6812,
                  slug: "recorded-workshop",
                  name: "Recorded Workshop",
                  type: "Posts::Event",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }

        return new Response(
          JSON.stringify({
            page: 2,
            per_page: 2,
            has_next_page: false,
            records: [
              {
                id: 6813,
                slug: "in-person-meetup",
                name: "In-Person Meetup",
                type: "Posts::Event",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (
        target.includes("/internal_api/spaces/6801/posts/recorded-workshop")
      ) {
        return new Response(
          JSON.stringify({
            id: 6812,
            slug: "recorded-workshop",
            name: "Recorded Workshop",
            type: "Posts::Event",
            tiptap_body: {
              inline_attachments: [
                {
                  type: "video",
                  hls_url: "https://cdn.example/events-6812/hls/playlist.m3u8",
                  media_transcript_id: 6812,
                },
              ],
              body: {
                type: "doc",
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: "Slides and summary." }],
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.includes("/internal_api/spaces/6801/posts/in-person-meetup")) {
        return new Response(
          JSON.stringify({
            id: 6813,
            slug: "in-person-meetup",
            name: "In-Person Meetup",
            type: "Posts::Event",
            tiptap_body: {
              body: {
                type: "doc",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: "In-person meetup schedule and location.",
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

      if (target.includes("/internal_api/spaces/6801")) {
        return new Response(
          JSON.stringify({
            id: 6801,
            slug: "community-events",
            name: "Live Events",
            post_type: "event",
            display_view: "posts",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response("Not found", { status: 404 });
    },
  });

  await sandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/6801",
  );

  await sandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/6801/posts?only_pinned=true&used_on=pinned_post_sidebar&page=1",
  );

  await sandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/6801/posts?sort=desc&past_events=true&used_on=posts&include_top_pinned_post=true&page=1",
  );

  await new Promise((resolve) => setTimeout(resolve, 20));

  sandbox.windowObj.postMessage(
    { source: "opfs-media-packager", type: "collect-space-posts-outline" },
    "https://training.example",
  );

  await new Promise((resolve) => setTimeout(resolve, 60));

  const outlines = sandbox.postedMessages
    .map(
      (entry) =>
        fromVmRealm(entry.data) as {
          readonly type?: string;
          readonly outline?: {
            readonly topics: readonly {
              readonly fileTitle: string;
              readonly url: string;
              readonly folderPath: readonly string[];
            }[];
          };
        },
    )
    .filter((entry) => entry.type === "track-outline");

  const finalOutline = outlines.at(-1)?.outline;

  assert.strictEqual(finalOutline?.topics.length, 3);

  assert.deepStrictEqual(
    finalOutline?.topics.map((item) => item.fileTitle),
    ["1. Inline Recorded Event", "2. Recorded Workshop", "3. In-Person Meetup"],
  );

  assert.strictEqual(
    finalOutline?.topics[0]?.folderPath[0],
    "(Live) Live Events",
  );

  const batch = await sandbox.runBatchProbe(
    (finalOutline?.topics || []).map((item, topicIndex) => ({
      topicIndex,
      id: String(6811 + topicIndex),
      title: item.fileTitle,
      url: item.url,
    })),
  );

  assert.strictEqual(batch.unresolvedIndices.length, 0);

  const inlineStream = fromVmRealm(batch.discovered.get(0)) as {
    readonly mediaUrl?: string;
    readonly subtitles?: readonly { readonly url: string }[];
  };

  assert.strictEqual(
    inlineStream.mediaUrl,
    "https://cdn.example/events-6811/hls/playlist.m3u8",
  );

  assert.deepStrictEqual(
    inlineStream.subtitles?.map((track) => track.url),
    ["https://training.example/media_transcripts/6811.vtt"],
  );

  assert.strictEqual(
    requestedUrls.some((url) => url.includes("/posts/inline-recorded-event")),
    false,
  );

  const workshopStream = fromVmRealm(batch.discovered.get(1)) as {
    readonly mediaUrl?: string;
    readonly subtitles?: readonly { readonly url: string }[];
  };

  assert.strictEqual(
    workshopStream.mediaUrl,
    "https://cdn.example/events-6812/hls/playlist.m3u8",
  );

  assert.deepStrictEqual(
    workshopStream.subtitles?.map((track) => track.url),
    ["https://training.example/media_transcripts/6812.vtt"],
  );

  const meetupStream = fromVmRealm(batch.discovered.get(2)) as {
    readonly mediaUrl?: string;
    readonly documents?: { readonly markdown?: string };
  };

  assert.strictEqual(meetupStream.mediaUrl, "");
  assert.ok(meetupStream.documents?.markdown?.includes("meetup schedule"));
});
