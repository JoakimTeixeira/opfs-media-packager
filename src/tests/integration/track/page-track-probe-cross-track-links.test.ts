import { assert, test } from "vitest";
import { fromVmRealm } from "./__mocks__/page-track-probe-environment.ts";
import { createProbeSandbox } from "./__mocks__/page-track-probe-sandbox.ts";

test("excludes cross-track entity pills from linkedUrls and strips membership promo lines while keeping supplementary articles", async () => {
  const fetchedUrls: string[] = [];

  const crossTrackOnlyPayload = {
    id: 502,
    name: "Primary Topic",
    media_settings: {
      video_variants: {
        hls: "https://media.example.net/sample-track-502/master.m3u8",
      },
    },
    rich_text_body: {
      body: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Primary topic content." }],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Para membros",
                marks: [{ type: "bold" }],
              },
            ],
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Example code ",
                marks: [{ type: "bold" }],
              },
              { type: "entity", attrs: { sgid: "sgid-other-root" } },
            ],
          },
          {
            type: "paragraph",
            content: [{ type: "entity", attrs: { sgid: "sgid-other-2" } }],
          },
        ],
      },
      sgids_to_object_map: {
        "sgid-other-2": {
          name: "#Other Track Topic",
          url: "https://training.example/c/other-track/sections/22/lessons/601",
        },
        "sgid-other-root": {
          name: "#Other Track Home",
          url: "https://training.example/c/linked-track",
        },
      },
    },
  };

  const mixedLinksPayload = {
    id: 503,
    name: "Introduction",
    media_settings: {
      video_variants: {
        hls: "https://media.example.net/sample-track-503/master.m3u8",
      },
    },
    rich_text_body: {
      body: {
        type: "doc",
        content: [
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
                        text: "Supplementary article",
                        marks: [
                          {
                            type: "link",
                            attrs: {
                              href: "https://training.example/c/articles/sample-article",
                            },
                          },
                        ],
                      },
                    ],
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
                              { type: "text", text: "Para membros " },
                              {
                                type: "entity",
                                attrs: { sgid: "sgid-other-1" },
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      sgids_to_object_map: {
        "sgid-other-1": {
          name: "#Linked Topic",
          url: "https://training.example/c/other-track/sections/22/lessons/602",
        },
      },
    },
  };

  const continuationOnlyPayload = {
    id: 504,
    name: "Continue here",
    featured_media_enabled: false,
    rich_text_body: {
      body: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Continue in " },
              { type: "entity", attrs: { sgid: "sgid-next-track" } },
            ],
          },
          {
            type: "heading",
            attrs: { level: 2 },
            content: [
              {
                type: "text",
                text: "Watch live sessions",
                marks: [
                  {
                    type: "link",
                    attrs: {
                      href: "https://training.example/c/community-sessions/",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
      sgids_to_object_map: {
        "sgid-next-track": {
          name: "Next Track",
          url: "https://training.example/c/next-track",
        },
      },
    },
  };

  const sandbox = createProbeSandbox({
    pageUrl: "https://training.example/c/sample-track/sections/21/lessons/501",
    fetchImpl: async (url) => {
      const target = String(url);

      fetchedUrls.push(target);

      if (target.endsWith("/api/sections/21/lessons/501")) {
        return new Response(
          JSON.stringify({
            id: 501,
            media: { hls_url: "https://media.example.net/501/master.m3u8" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (target.endsWith("/api/sections/21/lessons/502")) {
        return new Response(JSON.stringify(crossTrackOnlyPayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (target.endsWith("/api/sections/21/lessons/503")) {
        return new Response(JSON.stringify(mixedLinksPayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (target.endsWith("/api/sections/22/lessons/504")) {
        return new Response(JSON.stringify(continuationOnlyPayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      return new Response("Not Found", { status: 404 });
    },
  });

  await sandbox.windowObj.fetch(
    "https://training.example/api/sections/21/lessons/501",
  );

  await new Promise<void>((resolve) => setTimeout(resolve, 30));
  fetchedUrls.length = 0;

  const result = await sandbox.runBatchProbe([
    {
      topicIndex: 0,
      id: "502",
      title: "1.2 Primary Topic",
      url: "https://training.example/c/sample-track/sections/21/lessons/502",
    },
    {
      topicIndex: 1,
      id: "503",
      title: "1.3 Introduction",
      url: "https://training.example/c/sample-track/sections/21/lessons/503",
    },
    {
      topicIndex: 2,
      id: "504",
      title: "2.1 Continue here",
      url: "https://training.example/c/sample-track/sections/22/lessons/504",
    },
  ]);

  assert.deepStrictEqual(fromVmRealm(result.unresolvedIndices), [1]);

  const resolvedCrossTrackOnly = result.discovered.get(0);

  assert.strictEqual(
    resolvedCrossTrackOnly?.mediaUrl,
    "https://media.example.net/sample-track-502/master.m3u8",
  );

  const crossTrackMarkdown = resolvedCrossTrackOnly?.documents?.markdown || "";

  assert.strictEqual(crossTrackMarkdown.includes("Para membros"), false);
  assert.strictEqual(crossTrackMarkdown.includes("Other Track Topic"), false);

  assert.strictEqual(crossTrackMarkdown.includes("Other Track Home"), false);

  assert.deepStrictEqual(fromVmRealm(result.unresolvedLinkLists["1"]), [
    "https://training.example/c/articles/sample-article",
  ]);

  const mixedMarkdown = result.partialTopics.get(1)?.documents?.markdown || "";

  assert.strictEqual(mixedMarkdown.includes("Supplementary article"), true);
  assert.strictEqual(mixedMarkdown.includes("Para membros"), false);
  assert.strictEqual(mixedMarkdown.includes("Linked Topic"), false);

  const continuationTopic = result.discovered.get(2);

  assert.strictEqual(continuationTopic?.mediaUrl, "");

  const continuationMarkdown = continuationTopic?.documents?.markdown || "";

  assert.strictEqual(
    continuationMarkdown.startsWith("# 2.1 Continue here\n\n"),
    true,
  );

  assert.strictEqual(
    continuationMarkdown.includes(
      "[Next Track](https://training.example/c/next-track)",
    ),
    true,
  );

  assert.strictEqual(
    continuationMarkdown.includes(
      "## [Watch live sessions](https://training.example/c/community-sessions/)",
    ),
    true,
  );

  assert.strictEqual(
    fetchedUrls.some((url) => url.includes("/other-track/")),
    false,
  );

  assert.strictEqual(
    fetchedUrls.some((url) => url.includes("/next-track")),
    false,
  );
});
