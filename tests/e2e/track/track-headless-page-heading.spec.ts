import { test, expect } from "../support/extension.ts";
import { contentScript } from "./support/track-page.ts";

test("get-page-heading skips empty heading nodes and returns the visible topic title instead of document.title", async ({
  sharedBrowser,
}) => {
  const page = await sharedBrowser.newPage();

  try {
    await page.route("https://training.example/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html>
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
      }),
    );

    await page.goto(
      "https://training.example/c/ai-workshop-recording/sections/9102/lessons/34105",
    );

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

    const response = await page.evaluate(() => {
      const listeners = (
        window as unknown as {
          readonly __pageHeadingListeners: ((
            runtimeMessage: Record<string, unknown>,
            sender: Record<string, unknown>,
            sendResponse: (value: unknown) => void,
          ) => unknown)[];
        }
      ).__pageHeadingListeners;

      const replyBox = { title: "" };

      for (const listener of listeners) {
        listener({ type: "get-page-heading" }, {}, (payload) => {
          const record = payload as { readonly title?: string } | undefined;

          if (typeof record?.title === "string") replyBox.title = record.title;
        });
      }

      return replyBox.title;
    });

    expect(response).toBe("Subagent, Multi Agent and Agent Teams");
  } finally {
    await page.close();
  }
});
