import { test, assert } from "vitest";
import { fromVmRealm } from "./__mocks__/page-track-probe-environment.ts";
import { createProbeSandbox } from "./__mocks__/page-track-probe-sandbox.ts";

test("should detect quiz lessons without video or rich text as downloadable markdown documents during track scans", async () => {
  const spaceOverviewUrl = "https://training.example/c/search-optimization/";

  const sandbox = createProbeSandbox({
    pageUrl: spaceOverviewUrl,
    fetchImpl: async (url) => {
      const target = String(url);

      if (target.includes("/internal_api/spaces/2190")) {
        return new Response(
          JSON.stringify({
            id: 2190,
            name: "Search Optimization",
            slug: "search-optimization",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (
        target.includes("/internal_api/courses/2190/sections/104/lessons/4669")
      ) {
        return new Response(
          JSON.stringify({
            id: 4669,
            name: "Core Crawling Concepts",
            featured_media_embed: {
              embed_type: "video",
              title: "Core Crawling Concepts",
              content: "https://vimeo.com/123456789/samplehash",
              html: '<iframe src="https://player.vimeo.com/video/123456789?h=samplehash"></iframe>',
            },
            rich_text_body: {},
            serialized_rich_text_body: null,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (
        target.includes("/internal_api/courses/2190/sections/105/lessons/4011")
      ) {
        return new Response(
          JSON.stringify({
            id: 4011,
            name: "Final Assessment",
            serialized_rich_text_body: null,
            rich_text_body: {},
            quiz: {
              id: 1320,
              passing_grade: 70,
              enforce_passing_grade: true,
              description: null,
              questions: [
                {
                  id: 601,
                  question_type: "single_choice",
                  statement:
                    "What is the primary goal of structured citations?",
                  options: [
                    { id: 901, value: "Improve answer verifiability" },
                    { id: 902, value: "Disable crawling" },
                  ],
                },
              ],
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

      return new Response("Not found", { status: 404 });
    },
  });

  await sandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/2190",
  );

  await new Promise((resolve) => setTimeout(resolve, 20));

  const batch = await sandbox.runBatchProbe([
    {
      topicIndex: 0,
      id: "4669",
      title: "1.1 Core Crawling Concepts",
      sectionTitle: "Advanced",
      url: "https://training.example/c/search-optimization/sections/104/lessons/4669",
    },
    {
      topicIndex: 1,
      id: "4011",
      title: "2.1 Final Assessment",
      sectionTitle: "Certificate",
      url: "https://training.example/c/search-optimization/sections/105/lessons/4011",
    },
  ]);

  assert.strictEqual(batch.unresolvedIndices.length, 0);

  const videoTopic = fromVmRealm(batch.discovered.get(0)) as {
    readonly embedUrl?: string;
  };

  assert.strictEqual(
    videoTopic.embedUrl,
    "https://player.vimeo.com/video/123456789?h=samplehash",
  );

  const quizTopic = fromVmRealm(batch.discovered.get(1)) as {
    readonly mediaUrl?: string;
    readonly documents?: { readonly markdown?: string };
  };

  assert.strictEqual(quizTopic.mediaUrl, "");

  assert.ok(quizTopic.documents?.markdown?.includes("# 2.1 Final Assessment"));

  assert.ok(quizTopic.documents?.markdown?.includes("Passing grade: 70%"));

  assert.ok(
    quizTopic.documents?.markdown?.includes(
      "## 1. What is the primary goal of structured citations?",
    ),
  );

  assert.ok(
    quizTopic.documents?.markdown?.includes(
      "- [ ] Improve answer verifiability",
    ),
  );
});
