import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import { test, expect } from "../../support/extension.ts";
import { contentScript } from "./support/track-page.ts";

test("should extract all 21 lessons across large, medium, and small responsive breakpoints even when aside unmounts below 1024px and 2 stray links exist", async ({
  sharedBrowser,
}) => {
  const responsiveCourseHtml = `<!doctype html><html><head><title>Curso Exemplo</title></head><body>
    <header><span>Curso Exemplo</span><button>Concluir aula</button></header>
    <nav aria-label="Lesson navigation">
      <a href="/c/sample-course/sections/101/lessons/1002">Aula 2</a>
      <a href="/c/sample-course/sections/101/lessons/1003">Aula 3</a>
    </nav>
    <div id="layout"></div>
    <main>
      <h2>Introdução ao Curso de Exemplo</h2>
    </main>
    <script>
      if (window.innerWidth >= 1024) {
        const aside = document.createElement("aside");
        aside.setAttribute("aria-label", "Barra lateral");
        const active = document.createElement("div");
        active.innerHTML = "<span>Introdução ao Curso de Exemplo</span><span>Aula</span>";
        aside.append(active);
        for (let i = 2; i <= 21; i += 1) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.innerHTML = "<span>Aula " + i + "</span><span>Aula</span>";
          aside.append(btn);
        }
        document.getElementById("layout").append(aside);
      }
    </script>
  </body></html>`;

  const breakpoints = [
    { name: "large", width: 1440, height: 900, expectVisibleAside: true },
    { name: "medium", width: 820, height: 900, expectVisibleAside: false },
    { name: "small", width: 600, height: 900, expectVisibleAside: false },
  ] as const;

  for (const breakpoint of breakpoints) {
    const context = await sharedBrowser.newContext({
      viewport: { width: breakpoint.width, height: breakpoint.height },
    });

    try {
      await context.route("**/*", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: responsiveCourseHtml,
        });
      });

      await context.addInitScript(`
        window.__messages = [];
        window.__runtimeListeners = [];
        window.chrome = {
          runtime: {
            sendMessage(msg) { window.__messages.push(msg); return Promise.resolve({ ok: true }); },
            onMessage: { addListener(fn) { window.__runtimeListeners.push(fn); } }
          }
        };
      `);

      await context.addInitScript({ content: contentScript });
      const page = await context.newPage();

      await page.goto(
        "https://training.example/c/sample-course/sections/101/lessons/1001",
        { waitUntil: "domcontentloaded" },
      );

      const visibleAsideCount = await page.locator("aside").count();

      expect(
        visibleAsideCount > 0,
        `${breakpoint.name} viewport aside visibility`,
      ).toBe(breakpoint.expectVisibleAside);

      await expect
        .poll(
          async () => {
            return await page.evaluate(() => {
              const mockWindow = window as ExternalValue as {
                readonly __messages: readonly {
                  readonly type?: string;
                  readonly outline?: {
                    readonly topics?: readonly ExternalValue[];
                  };
                }[];
              };

              const outlines = mockWindow.__messages.filter(
                (recordedMessage) => recordedMessage.type === "track-outline",
              );

              return outlines.at(-1)?.outline?.topics?.length ?? 0;
            });
          },
          { timeout: 6000 },
        )
        .toBe(21);

      // Temporary offscreen desktop iframe must be cleaned up immediately after extraction.
      await expect(page.locator("iframe")).toHaveCount(0);
    } finally {
      await context.close();
    }
  }
});

test("should collect the current sidebar while the previous Topic's desktop frame is still loading", async ({
  sharedBrowser,
}) => {
  const context = await sharedBrowser.newContext({
    viewport: { width: 650, height: 900 },
  });

  const firstUrl =
    "https://training.example/c/first-track/sections/1/lessons/1";

  const secondUrl =
    "https://training.example/c/second-track/sections/1/lessons/2";

  const releaseFirstFrame = { finish: () => {} };

  const pendingFirstFrame = new Promise<void>((resolve) => {
    releaseFirstFrame.finish = resolve;
  });

  try {
    await context.addInitScript(`
      window.__outlines = [];
      window.chrome = {
        runtime: {
          sendMessage(message) {
            if (message.type === "track-outline") window.__outlines.push(message.outline.title);
            return Promise.resolve({ ok: true });
          },
          onMessage: { addListener() {} }
        }
      };
    `);

    await context.addInitScript({ content: contentScript });
    const page = await context.newPage();

    await context.route("https://training.example/**", async (route) => {
      const firstTrack = route.request().url() === firstUrl;

      if (firstTrack && route.request().frame().parentFrame()) {
        await pendingFirstFrame;
        await route.abort().catch(() => {});

        return;
      }

      const title = firstTrack ? "First Track" : "Second Track";

      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>${title}</title><header><span>${title}</span></header>
          <main><h2>Topic Introduction</h2></main><script>
            if (innerWidth >= 1024) {
              document.body.insertAdjacentHTML("beforeend", '<aside aria-label="Sidebar">' +
                '<button><span>Topic Overview</span><span>Aula</span></button>' +
                '<button><span>Topic Practice</span><span>Aula</span></button></aside>');
            }
          </script>`,
      });
    });

    const firstFrameRequested = page.waitForRequest(
      (request) =>
        request.url() === firstUrl && Boolean(request.frame().parentFrame()),
    );

    await page.goto(firstUrl, { waitUntil: "domcontentloaded" });
    await firstFrameRequested;

    await page.evaluate((url) => {
      history.pushState(null, "", url);
      document.title = "Second Track";
      document.querySelector("header span")!.textContent = "Second Track";
    }, secondUrl);

    await expect
      .poll(
        () =>
          page.evaluate(() =>
            (window as ExternalValue as { __outlines: string[] }).__outlines.at(
              -1,
            ),
          ),
        { timeout: 3500 },
      )
      .toBe("Second Track");

    releaseFirstFrame.finish();
    await expect(page.locator("iframe")).toHaveCount(0);

    expect(
      await page.evaluate(
        () => (window as ExternalValue as { __outlines: string[] }).__outlines,
      ),
    ).not.toContain("First Track");
  } finally {
    releaseFirstFrame.finish();
    await context.close();
  }
});
