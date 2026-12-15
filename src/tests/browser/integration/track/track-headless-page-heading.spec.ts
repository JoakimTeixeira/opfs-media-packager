import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import type { Browser } from "@playwright/test";
import { test, expect } from "../../support/extension.ts";
import { contentScript } from "./support/track-page.ts";

async function queryPageHeading(
  sharedBrowser: Browser,
  targetUrl: string,
  htmlBody: string,
): Promise<string> {
  const page = await sharedBrowser.newPage();

  try {
    await page.route("https://training.example/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: htmlBody,
      }),
    );

    await page.goto(targetUrl);

    await page.addScriptTag({
      content: `
        window.__pageHeadingListeners = [];
        window.chrome = {
          runtime: {
            sendMessage() { return Promise.resolve({ ok: true }); },
            onMessage: { addListener(listener) { window.__pageHeadingListeners.push(listener); } }
          }
        };
      `,
    });

    await page.addScriptTag({ content: contentScript });

    return await page.evaluate(() => {
      const listeners = (
        window as ExternalValue as {
          readonly __pageHeadingListeners: ((
            runtimeMessage: Record<string, ExternalValue>,
            sender: Record<string, ExternalValue>,
            sendResponse: (value: ExternalValue) => void,
          ) => ExternalValue)[];
        }
      ).__pageHeadingListeners;

      const replyBox = { title: "" };

      for (const listener of listeners) {
        listener({ type: "get-page-heading" }, {}, (payload) => {
          const record = payload as { readonly title?: string } | undefined;

          if (typeof record?.title === "string") {
            replyBox.title = record.title;
          }
        });
      }

      return replyBox.title;
    });
  } finally {
    await page.close();
  }
}

test("get-page-heading skips empty heading nodes and returns the visible topic title instead of document.title", async ({
  sharedBrowser,
}) => {
  const heading = await queryPageHeading(
    sharedBrowser,
    "https://training.example/c/ai-workshop-recording/sections/9102/lessons/34105",
    `<!doctype html><html>
      <head><title>AI Workshop Recording | Academy</title></head>
      <body>
        <header><h1>Workshop Navigation Header</h1></header>
        <aside><h2>Sidebar Section Title</h2></aside>
        <main>
          <h1>   </h1>
          <h2></h2>
          <h2>Subagent, Multi Agent and Agent Teams</h2>
          <article><h2>References</h2></article>
        </main>
      </body>
    </html>`,
  );

  expect(heading).toBe("Subagent, Multi Agent and Agent Teams");
});

test("get-page-heading skips back-navigation h1 headings and strips duplicate layered site suffixes from document.title", async ({
  sharedBrowser,
}) => {
  const postHeading = await queryPageHeading(
    sharedBrowser,
    "https://training.example/c/weekly-classes/database-scaling-part-1",
    `<!doctype html><html>
      <head><title>Weekly Classes | Dev Club | Dev club</title></head>
      <body>
        <main>
          <h1>Voltar para Aulas Semanais</h1>
          <h1>Database Scaling: Query Plan to Read Replica</h1>
        </main>
      </body>
    </html>`,
  );

  expect(postHeading).toBe("Database Scaling: Query Plan to Read Replica");

  const titleFallbackHeading = await queryPageHeading(
    sharedBrowser,
    "https://training.example/c/mcp-fundamentals/sections/1250/lessons/4837",
    `<!doctype html><html>
      <head><title>MCP Fundamentals | Dev Club | Dev club</title></head>
      <body>
        <main>
          <h1>Voltar</h1>
        </main>
      </body>
    </html>`,
  );

  expect(titleFallbackHeading).toBe("MCP Fundamentals");
});
