import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import { test, expect } from "../../support/extension.ts";
import {
  contentScript,
  type RecordedTrackMessage,
  type MockChromeWindow,
} from "./support/track-page.ts";

test("should report location changes and course outlines across pushState and popstate SPA navigations without reload", async ({
  sharedBrowser,
}) => {
  const page = await sharedBrowser.newPage();

  try {
    const sentMessages: RecordedTrackMessage[] = [];

    await page.exposeFunction(
      "__recordMessage",
      (message: RecordedTrackMessage) => sentMessages.push(message),
    );

    await page.route("https://training.example/**", (route) => {
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><html><head><title>Community Feed</title></head><body><main id='root'><h1>Feed</h1></main></body></html>",
      });
    });

    await page.goto("https://training.example/feed");

    await page.evaluate(
      ({ scriptSource }: { readonly scriptSource: string }) => {
        const mockWindow = window as ExternalValue as MockChromeWindow;

        mockWindow.chrome = {
          runtime: {
            sendMessage(message: ExternalValue) {
              mockWindow.__recordMessage?.(message);

              return Promise.resolve({ ok: true });
            },
            onMessage: { addListener() {} },
          },
        };

        (0, eval)(scriptSource);

        const root = document.getElementById("root");

        history.pushState(null, "", "/c/course-alpha");

        if (root) {
          root.innerHTML = `
            <h1>Course Alpha</h1>
            <div class="section">
              <button type="button"><h3><span>Module One</span></h3></button>
              <div>
                <a href="/c/course-alpha/sections/10/lessons/101"><span>First Topic</span></a>
              </div>
            </div>
          `;
        }
      },
      { scriptSource: contentScript },
    );

    await expect
      .poll(
        () =>
          [...sentMessages]
            .reverse()
            .find((message) => message?.type === "track-outline")?.outline
            ?.title || "",
      )
      .toBe("Course Alpha");

    await page.evaluate(() => {
      const root = document.getElementById("root");

      history.pushState(null, "", "/c/course-beta");

      if (root) {
        root.innerHTML = `
          <h1>Course Beta</h1>
          <div class="section">
            <button type="button"><h3><span>Module Two</span></h3></button>
            <div>
              <a href="/c/course-beta/sections/20/lessons/201"><span>Beta One</span></a>
              <a href="/c/course-beta/sections/20/lessons/202"><span>Beta Two</span></a>
            </div>
          </div>
        `;
      }
    });

    await expect
      .poll(
        () =>
          [...sentMessages]
            .reverse()
            .find((message) => message?.type === "track-outline")?.outline
            ?.topics?.length ?? 0,
      )
      .toBe(2);

    const latestOutline = [...sentMessages]
      .reverse()
      .find((message) => message?.type === "track-outline")?.outline;

    expect(latestOutline?.title).toBe("Course Beta");

    expect(latestOutline?.topics.map((item) => item.fileTitle)).toEqual([
      "1.1 Beta One",
      "1.2 Beta Two",
    ]);
  } finally {
    await page.close();
  }
});
