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

  try {
    await source.goto(`${origin}/c/one`);
    await source.bringToFront();

    const popupOpened = context.waitForEvent("page");

    await serviceWorker.evaluate(async (url) => {
      await chrome.tabs.create({ active: false, url });
    }, `chrome-extension://${extensionId}/src/popup.html`);

    const popup = await popupOpened;

    try {
      const trackTitle = popup.locator(".track-title");
      const videoTitles = popup.locator(".item .title");
      const navigationTimeout = 10_000;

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
