import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import { test, expect } from "../../support/extension.ts";
import { contentScript, type MockChromeWindow } from "./support/track-page.ts";

test("should discard stream, subtitle, and document bridge messages from a previous SPA Topic", async ({
  sharedBrowser,
}) => {
  const context = await sharedBrowser.newContext();
  const page = await context.newPage();

  try {
    await page.route("https://training.example/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><main><h1>Topic</h1></main>",
      }),
    );

    await page.addInitScript(() => {
      const extensionWindow = window as ExternalValue as MockChromeWindow & {
        __messages?: ExternalValue[];
      };

      extensionWindow.__messages = [];

      extensionWindow.chrome = {
        runtime: {
          sendMessage: async (message) => {
            extensionWindow.__messages?.push(message as never);

            return { ok: true };
          },
          onMessage: {
            addListener: (listener) => {
              extensionWindow.__onMsg = listener;
            },
          },
        },
      };
    });

    await page.addInitScript({ content: contentScript });

    await page.goto(
      "https://training.example/c/sample-track/sections/1/lessons/1",
    );

    await page.evaluate(() => {
      history.pushState(null, "", "/c/sample-track/sections/1/lessons/2");
      dispatchEvent(new PopStateEvent("popstate"));
    });

    const result = await page.evaluate(() => {
      const extensionWindow = window as ExternalValue as MockChromeWindow & {
        __messages?: ExternalValue[];
      };

      const previousUrl =
        "https://training.example/c/sample-track/sections/1/lessons/1";

      for (const [type, details] of [
        [
          "track-stream",
          { stream: { mediaUrl: "https://media.example/old.m3u8" } },
        ],
        [
          "page-subtitle-tracks",
          { tracks: [{ url: "https://media.example/old.vtt" }] },
        ],
        ["page-topic-documents", { documents: { markdown: "# Old" } }],
      ] as const) {
        window.postMessage(
          {
            source: "opfs-media-packager",
            type,
            pageUrl: previousUrl,
            ...details,
          },
          location.origin,
        );
      }

      return new Promise((resolve) =>
        setTimeout(
          () =>
            resolve(
              extensionWindow.__messages?.filter((message) =>
                [
                  "page-track-stream",
                  "page-subtitle-tracks",
                  "page-topic-documents",
                ].includes((message as { type?: string }).type || ""),
              ),
            ),
          50,
        ),
      );
    });

    expect(result).toEqual([]);
  } finally {
    await context.close();
  }
});

test("should carry the source Topic URL with each page bridge message", async ({
  sharedBrowser,
}) => {
  const context = await sharedBrowser.newContext();
  const page = await context.newPage();

  try {
    await page.route("https://training.example/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><main><h1>Topic</h1></main>",
      }),
    );

    await page.addInitScript(() => {
      const extensionWindow = window as ExternalValue as MockChromeWindow & {
        __messages?: ExternalValue[];
      };

      extensionWindow.__messages = [];

      extensionWindow.chrome = {
        runtime: {
          sendMessage: async (message) => {
            extensionWindow.__messages?.push(message as never);

            return { ok: true };
          },
          onMessage: {
            addListener: (listener) => {
              extensionWindow.__onMsg = listener;
            },
          },
        },
      };
    });

    await page.addInitScript({ content: contentScript });

    await page.goto(
      "https://training.example/c/sample-track/sections/1/lessons/1",
    );

    await page.evaluate(() => {
      const extensionWindow = window as ExternalValue as MockChromeWindow & {
        __messages: ExternalValue[];
      };

      extensionWindow.__messages = [];

      extensionWindow.chrome = {
        runtime: {
          sendMessage: async (message) => {
            extensionWindow.__messages.push(message);

            return { ok: true };
          },
          onMessage: {
            addListener: (listener) => {
              extensionWindow.__onMsg = listener;
            },
          },
        },
      };

      window.postMessage(
        {
          source: "opfs-media-packager",
          type: "track-stream",
          pageUrl: location.href,
          stream: { mediaUrl: "https://media.example/video/master.m3u8" },
        },
        location.origin,
      );

      window.postMessage(
        {
          source: "opfs-media-packager",
          type: "page-subtitle-tracks",
          pageUrl: location.href,
          tracks: [{ url: "https://media.example/video-en.vtt" }],
        },
        location.origin,
      );

      window.postMessage(
        {
          source: "opfs-media-packager",
          type: "page-topic-documents",
          pageUrl: location.href,
          documents: { markdown: "# Topic" },
        },
        location.origin,
      );
    });

    await expect
      .poll(() =>
        page.evaluate(() => {
          const extensionWindow =
            window as ExternalValue as MockChromeWindow & {
              __messages: { type?: string; pageUrl?: string }[];
            };

          return extensionWindow.__messages.map(({ type, pageUrl }) => ({
            type,
            pageUrl,
          }));
        }),
      )
      .toEqual([
        { type: "page-track-stream", pageUrl: page.url() },
        { type: "page-subtitle-tracks", pageUrl: page.url() },
        { type: "page-topic-documents", pageUrl: page.url() },
      ]);
  } finally {
    await context.close();
  }
});
