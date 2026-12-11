import type { ExternalValue } from "../../../lib/security/external-values.ts";
import { test, expect } from "../support/extension.ts";

test("should refresh the popup's Track and video lists when navigating away and returning", async ({
  extensionFixture,
}) => {
  const { context, extensionId, serviceWorker } = extensionFixture;
  const origin = "https://training.example.test";

  await context.route(`${origin}/**`, async (route) => {
    if (new URL(route.request().url()).pathname.endsWith(".m3u8")) {
      await route.fulfill({
        contentType: "application/vnd.apple.mpegurl",
        body: "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\n720p.m3u8\n",
      });

      return;
    }

    await route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><title>Sample Training</title><main></main>
      <script>
        function showPage() {
          const track = location.pathname.split("/")[2];
          const main = document.querySelector("main");
          if (!track) {
            main.innerHTML = "<h1>Home</h1>";
            return;
          }
          const title = track === "one" ? "First" : "Second";
          main.innerHTML = '<h1>' + title + ' Track</h1><div class="section">' +
            '<button type="button"><h3><span>Sample Section</span></h3></button>' +
            '<div><a href="/c/' + track + '/sections/1/lessons/1"><span>' +
            title + ' Topic</span></a></div></div>';
          document.title = title + " Track";
          fetch("/media/" + track + "/master.m3u8", { cache: "no-store" });
        }
        window.addEventListener("popstate", showPage);
        window.navigateTo = (path) => {
          history.pushState(null, "", path);
          showPage();
        };
        showPage();
      </script>`,
    });
  });

  const source = await context.newPage();
  const navigationTimeout = 10_000;

  try {
    await source.goto(`${origin}/c/one`);
    await source.bringToFront();
    await expect(source.locator("main h1")).toHaveText("First Track");

    const sourceTabId = await serviceWorker.evaluate(async (sourceUrl) => {
      const [sourceTab] = await chrome.tabs.query({ url: sourceUrl });

      return sourceTab?.id;
    }, `${origin}/c/one`);

    expect(sourceTabId).toBeDefined();

    if (sourceTabId === undefined) {
      throw new Error(
        "The source Track tab was not available to the extension.",
      );
    }

    await serviceWorker.evaluate(async (tabId) => {
      await chrome.tabs.sendMessage(tabId, { type: "collect-track-outline" });
    }, sourceTabId);

    await expect
      .poll(
        async () =>
          serviceWorker.evaluate(async (tabId) => {
            const storedOutline = await chrome.storage.session.get(
              `track-outline:${tabId}`,
            );

            const storedDetections = await chrome.storage.session.get(
              `detections:${tabId}`,
            );

            const outline = storedOutline[`track-outline:${tabId}`] as
              { readonly title?: string } | undefined;

            const detections = storedDetections[`detections:${tabId}`] as
              | {
                  readonly streams?: readonly { readonly title?: string }[];
                }
              | undefined;

            return {
              trackTitle: outline?.title,
              videoTitle: detections?.streams?.[0]?.title,
            };
          }, sourceTabId),
        { timeout: navigationTimeout },
      )
      .toEqual({ trackTitle: "First Track", videoTitle: "First Track" });

    const popupOpened = context.waitForEvent("page");

    await serviceWorker.evaluate(async (url) => {
      await chrome.tabs.create({ active: false, url });
    }, `chrome-extension://${extensionId}/src/popup.html`);

    const popup = await popupOpened;

    try {
      const trackTitle = popup.locator(".track-title");
      const videoTitles = popup.locator(".item .title");

      await expect(trackTitle).toHaveText("First Track", {
        timeout: navigationTimeout,
      });

      await expect(videoTitles).toHaveText(["First Track"], {
        timeout: navigationTimeout,
      });

      await source.evaluate(() =>
        (
          window as ExternalValue as { navigateTo(path: string): void }
        ).navigateTo("/c/two"),
      );

      await expect(trackTitle).toHaveText("Second Track", {
        timeout: navigationTimeout,
      });

      await expect(videoTitles).toHaveText(["Second Track"], {
        timeout: navigationTimeout,
      });

      await source.evaluate(() =>
        (
          window as ExternalValue as { navigateTo(path: string): void }
        ).navigateTo("/home"),
      );

      await expect(trackTitle).toHaveCount(0);
      await expect(videoTitles).toHaveCount(0);

      await source.goBack();

      await expect(trackTitle).toHaveText("Second Track", {
        timeout: navigationTimeout,
      });

      await expect(videoTitles).toHaveText(["Second Track"], {
        timeout: navigationTimeout,
      });

      await source.goBack();

      await expect(trackTitle).toHaveText("First Track", {
        timeout: navigationTimeout,
      });

      await expect(videoTitles).toHaveText(["First Track"], {
        timeout: navigationTimeout,
      });
    } finally {
      await popup.close();
    }
  } finally {
    await source.close();
    await context.unroute(`${origin}/**`);
  }
});
