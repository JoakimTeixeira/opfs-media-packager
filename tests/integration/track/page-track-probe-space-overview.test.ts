import { test, assert } from "vitest";
import { fromVmRealm } from "./__mocks__/page-track-probe-environment.ts";
import { createProbeSandbox } from "./__mocks__/page-track-probe-sandbox.ts";

test("should publish outline from course overview /c/<slug> pages, synthesize lesson requests, and skip video-only markdown for downloadable embeds", async () => {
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
    (entry) => fromVmRealm(entry.data) as Record<string, unknown>,
  );

  const outlineMessage = posted.find(
    (entry) => entry.type === "track-outline",
  ) as
    { readonly outline?: { readonly items: readonly unknown[] } } | undefined;

  assert.strictEqual(outlineMessage?.outline?.items.length, 2);

  // Batch probe works straight from /c/<slug> without a prior lesson API observation.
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
    readonly documents?: unknown;
  };

  assert.strictEqual(
    probed?.embedUrl,
    `https://iframely.net/api/iframe?url=${encodeURIComponent(shareUrl)}&key=sample-key`,
  );

  // Downloadable video embeds without rich-text body must not emit video-only .md notes.
  assert.strictEqual(probed?.documents, undefined);
});
