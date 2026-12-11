import { test, assert } from "vitest";
import { fromVmRealm } from "./__mocks__/page-track-probe-environment.ts";
import { createProbeSandbox } from "./__mocks__/page-track-probe-sandbox.ts";

test("should probe weekly card-view posts without sibling crawling, emit single-post details, and stay quiet on text forums", async () => {
  const classesSandbox = createProbeSandbox({
    pageUrl: "https://training.example/c/weekly-classes",
    fetchImpl: async (url) => {
      const target = String(url);

      if (target.includes("/internal_api/spaces/7701/posts/recent-class")) {
        return new Response(
          JSON.stringify({
            id: 7711,
            slug: "recent-class",
            name: "Recent Class",
            type: "Posts::Basic",
            tiptap_body: {
              inline_attachments: [
                {
                  type: "video",
                  hls_url: "https://cdn.example/classes-7711/hls/playlist.m3u8",
                  media_transcript_id: 7711,
                },
                {
                  signed_id: "pdf-7711",
                  filename: "PAPER.pdf",
                  content_type: "application/pdf",
                  url: "https://assets.example/rails/active_storage/blobs/redirect/token-pdf-7711/PAPER.pdf",
                },
              ],
              body: {
                type: "doc",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      { type: "entity", attrs: { sgid: "sgid-sibling" } },
                    ],
                  },
                ],
              },
              sgids_to_object_map: {
                "sgid-sibling": {
                  name: "Older Class",
                  url: "https://training.example/c/weekly-classes/older-class",
                },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.includes("/internal_api/spaces/7701/posts/older-class")) {
        return new Response(
          JSON.stringify({
            id: 7712,
            slug: "older-class",
            name: "Older Class",
            type: "Posts::Basic",
            tiptap_body: {
              inline_attachments: [
                {
                  type: "video",
                  hls_url: "https://cdn.example/classes-7712/hls/playlist.m3u8",
                },
              ],
              body: {
                type: "doc",
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: "Queue walkthrough." }],
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.includes("/internal_api/spaces/7701/posts?")) {
        return new Response(
          JSON.stringify({
            page: 1,
            per_page: 15,
            has_next_page: false,
            records: [
              {
                id: 7711,
                slug: "recent-class",
                name: "Recent Class",
                type: "Posts::Basic",
              },
              {
                id: 7712,
                slug: "older-class",
                name: "Older Class",
                type: "Posts::Basic",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.includes("/internal_api/spaces/7701")) {
        return new Response(
          JSON.stringify({
            id: 7701,
            slug: "weekly-classes",
            name: "Weekly Classes",
            post_type: "basic",
            display_view: "cards",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response("Not found", { status: 404 });
    },
  });

  await classesSandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/7701",
  );

  await classesSandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/7701/posts?used_on=cards&per_page=15&page=1",
  );

  await classesSandbox.waitForMessages("track-outline");

  const classesOutline = classesSandbox.postedMessages
    .map(
      (entry) =>
        fromVmRealm(entry.data) as {
          readonly type?: string;
          readonly outline?: {
            readonly topics: readonly {
              readonly url: string;
              readonly fileTitle: string;
            }[];
          };
        },
    )
    .find((entry) => entry.type === "track-outline")?.outline;

  assert.strictEqual(classesOutline?.topics.length, 2);

  const batch = await classesSandbox.runBatchProbe(
    (classesOutline?.topics || []).map((item, topicIndex) => ({
      topicIndex,
      id: String(7711 + topicIndex),
      title: item.fileTitle,
      url: item.url,
    })),
  );

  assert.strictEqual(batch.unresolvedIndices.length, 0);

  const recentStream = fromVmRealm(batch.discovered.get(0)) as {
    readonly mediaUrl?: string;
    readonly documents?: {
      readonly pdfs: readonly { readonly filename: string }[];
    };
  };

  assert.strictEqual(
    recentStream.mediaUrl,
    "https://cdn.example/classes-7711/hls/playlist.m3u8",
  );

  assert.strictEqual(recentStream.documents?.pdfs[0]?.filename, "PAPER.pdf");

  const detailSandbox = createProbeSandbox({
    pageUrl: "https://training.example/c/weekly-classes/benchmark-session",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          id: 7720,
          slug: "benchmark-session",
          name: "Benchmark Session",
          type: "Posts::Basic",
          tiptap_body: {
            inline_attachments: [
              {
                type: "video",
                hls_url: "https://cdn.example/classes-7720/hls/playlist.m3u8",
              },
              {
                signed_id: "pdf-7720",
                filename: "BENCHMARK.pdf",
                content_type: "application/pdf",
                url: "https://assets.example/docs/BENCHMARK.pdf",
              },
            ],
            body: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Benchmark findings." }],
                },
              ],
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });

  await detailSandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/7701/posts/benchmark-session",
  );

  await detailSandbox.waitForMessages("page-topic-documents", "track-stream");

  const detailTypes = detailSandbox.postedMessages.map(
    (entry) => (fromVmRealm(entry.data) as { readonly type?: string }).type,
  );

  assert.ok(detailTypes.includes("page-topic-documents"));
  assert.ok(detailTypes.includes("track-stream"));

  const forumSandbox = createProbeSandbox({
    pageUrl: "https://training.example/c/enterprise-forum",
    fetchImpl: async (url) => {
      if (String(url).includes("/posts")) {
        return new Response(
          JSON.stringify({
            page: 1,
            per_page: 15,
            has_next_page: false,
            records: [
              {
                id: 8801,
                slug: "discussion-one",
                name: "API Question",
                type: "Posts::Basic",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response(
        JSON.stringify({
          id: 8800,
          slug: "enterprise-forum",
          name: "Enterprise Forum",
          post_type: "basic",
          display_view: "posts",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });

  await forumSandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/8800",
  );

  await forumSandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/8800/posts?used_on=posts&per_page=15&page=1",
  );

  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.strictEqual(
    forumSandbox.postedMessages.some(
      (entry) =>
        (fromVmRealm(entry.data) as { readonly type?: string }).type ===
        "track-outline",
    ),
    false,
  );
});
