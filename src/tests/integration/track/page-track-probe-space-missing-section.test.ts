import type { ExternalValue } from "../../../lib/security/external-values.ts";
import { test, assert } from "vitest";
import { fromVmRealm } from "./__mocks__/page-track-probe-environment.ts";
import { createProbeSandbox } from "./__mocks__/page-track-probe-sandbox.ts";

test("should include Markdown from the active topic when the space outline omits its section", async () => {
  const pageUrl =
    "https://training.example/c/product-track/sections/906/lessons/3506";

  const sections = Array.from({ length: 5 }, (_, sectionIndex) => ({
    id: 901 + sectionIndex,
    name: `Section ${sectionIndex + 1}`,
    lessons: [
      {
        id: 3501 + sectionIndex,
        name: `Topic ${sectionIndex + 1}`,
        content_kind: "lesson",
      },
    ],
  }));

  const sandbox = createProbeSandbox({
    pageUrl,
    fetchImpl: async (url) => {
      const target = new URL(String(url));

      if (target.pathname === "/internal_api/spaces/9603") {
        return new Response(
          JSON.stringify({
            id: 9603,
            name: "Product Track",
            slug: "product-track",
            course_sections: sections,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (
        target.pathname ===
        "/internal_api/courses/9603/sections/906/lessons/3506"
      ) {
        return new Response(
          JSON.stringify({
            id: 3506,
            name: "Topic Six",
            section_id: 906,
            section_name: "Section Six",
            rich_text_body: {
              body: {
                type: "doc",
                content: [
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: "Topic six notes." }],
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response("Not found", { status: 404 });
    },
  });

  await sandbox.windowObj.fetch(
    "https://training.example/internal_api/spaces/9603",
  );

  await sandbox.waitForMessages("track-outline");

  await sandbox.windowObj.fetch(
    "https://training.example/internal_api/courses/9603/sections/906/lessons/3506",
  );

  await sandbox.waitForMessages("page-topic-documents");

  const posted = sandbox.postedMessages.map(
    (entry) => fromVmRealm(entry.data) as Record<string, ExternalValue>,
  );

  const outlineMessages = posted.filter(
    (entry) => entry.type === "track-outline",
  ) as {
    readonly outline?: {
      readonly topics: readonly {
        readonly id: string;
        readonly url: string;
        readonly fileTitle: string;
        readonly folderPath: readonly string[];
      }[];
    };
  }[];

  const finalTopics = outlineMessages.at(-1)?.outline?.topics || [];

  assert.equal(finalTopics.length, 6);

  assert.deepEqual(finalTopics.at(-1), {
    id: "3506",
    url: pageUrl,
    fileTitle: "6.1 Topic Six",
    folderPath: ["(Track) Product Track", "6. Section Six"],
  });

  const topicDocuments = posted.find(
    (entry) => entry.type === "page-topic-documents",
  ) as
    | {
        readonly documents?: { readonly markdown?: string };
      }
    | undefined;

  assert.match(topicDocuments?.documents?.markdown || "", /Topic six notes\./);
});
