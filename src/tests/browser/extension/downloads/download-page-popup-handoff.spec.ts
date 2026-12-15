import { createPopupSource, openExtensionPopup } from "../../support/popup.ts";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { type Page } from "@playwright/test";
import { test, expect } from "../../support/extension.ts";

test("should start a popup handoff automatically before surfacing a playlist failure", async ({
  extensionFixture,
}) => {
  const { context, extensionId } = extensionFixture;

  await context.route("https://media.example.test/**", (route) =>
    route.fulfill({
      body: "Not authorized",
      contentType: "application/vnd.apple.mpegurl",
      status: 403,
    }),
  );

  const popup = await context.newPage();
  const opened: { page: Page | null } = { page: null };

  try {
    await popup.goto(`chrome-extension://${extensionId}/src/popup.html`);
    const downloadPage = context.waitForEvent("page");

    await popup.evaluate(async () => {
      await chrome.runtime.sendMessage({
        type: "open-download",
        download: {
          autoStart: true,
          outputFormat: "mkv",
          qualityOptions: [
            {
              label: "720p",
              url: "https://media.example.test/asset/720p/video.m3u8",
            },
          ],
          selectedLabel: "720p",
          selectedQualityUrl:
            "https://media.example.test/asset/720p/video.m3u8",
          sourceUrl: "https://training.example/courses/course/lesson/1",
          subtitle: null,
          title: "E2E automatic handoff",
          url: "https://media.example.test/asset/720p/video.m3u8",
        },
      });
    });

    opened.page = await downloadPage;
    await opened.page.waitForLoadState();

    await expect(opened.page.locator("#message")).toHaveText(
      "Download could not start",
    );

    await expect(opened.page.locator("#details")).toContainText(
      "could not confirm access",
    );
  } finally {
    if (opened.page) {
      await opened.page.close();
    }

    await popup.close();
    await context.unroute("https://media.example.test/**");
  }
});

test("popup offers individual download modes, saves companion-documents-only mode, and preserves video title and container extension", async ({
  extensionFixture,
}) => {
  const { context, downloadsDir, extensionId, serviceWorker } =
    extensionFixture;

  const topicUrl =
    "https://training.example.test/c/sample-track/sections/1/lessons/101";

  const { source, tabId } = await createPopupSource(
    context,
    serviceWorker,
    topicUrl,
  );

  const openedPages: Page[] = [source];

  try {
    await serviceWorker.evaluate(
      async ({ currentTabId, sourceUrl }) => {
        await chrome.storage.local.remove([
          "trackDownloadMode",
          "segmentConcurrency",
        ]);

        await chrome.storage.session.set({
          [`detections:${currentTabId}`]: {
            pageUrl: sourceUrl,
            streams: [
              {
                host: "media.example.test",
                key: "https://media.example.test/lesson-101/",
                url: "https://media.example.test/lesson-101/playlist.m3u8",
                title: "1.1 Spec Driven Architecture",
                sourceUrl,
                subtitles: [],
                qualityOptions: [
                  {
                    label: "720p (1280×720)",
                    url: "https://media.example.test/lesson-101/720p/video.m3u8",
                  },
                ],
              },
            ],
            subtitles: [],
            documents: {
              markdown:
                "# 1.1 Spec Driven Architecture\n\nArchitecture checklist.\n",
              images: [],
              pdfs: [],
              diagrams: [],
              slides: [],
            },
          },
        });
      },
      { currentTabId: tabId, sourceUrl: topicUrl },
    );

    const popup = await openExtensionPopup(context, serviceWorker, extensionId);

    openedPages.push(popup);

    const modeSelect = popup.locator('select[aria-label="What to download"]');

    await expect(modeSelect).toBeVisible();

    await expect(modeSelect.locator("option")).toHaveText([
      "Videos + subtitles + companion documents",
      "Videos + subtitles only",
      "Companion documents only (Markdown, images, PDFs, diagrams, slides)",
    ]);

    const parallelSelect = popup.locator(
      'select[aria-label="Parallel segments"]',
    );

    await expect(parallelSelect).toBeVisible();
    await expect(parallelSelect).toHaveValue("3");
    await parallelSelect.selectOption("6");

    await expect
      .poll(() =>
        popup.evaluate(
          async () =>
            (await chrome.storage.local.get("segmentConcurrency"))
              .segmentConcurrency,
        ),
      )
      .toBe(6);

    await modeSelect.selectOption("documents");

    await expect(
      popup.locator('select[aria-label="Video quality"]'),
    ).toBeDisabled();

    await expect(
      popup.locator('select[aria-label="Subtitle language"]'),
    ).toBeDisabled();

    await expect(
      popup.locator('select[aria-label="Output format"]'),
    ).toBeDisabled();

    await expect(parallelSelect).toBeDisabled();

    await modeSelect.selectOption("videos");
    await expect(parallelSelect).toBeEnabled();
    await modeSelect.selectOption("documents");
    await expect(parallelSelect).toBeDisabled();

    const cdp = await context.newCDPSession(popup);

    await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });

    const targetDir = join(downloadsDir, "HLS Videos");

    const existingFiles = new Set(
      await readdir(targetDir).catch(() => [] as string[]),
    );

    const docsPagePromise = context.waitForEvent("page");

    await popup.locator(".download").click();
    const docsPage = await docsPagePromise;

    openedPages.push(docsPage);
    await docsPage.waitForLoadState();

    await expect(docsPage.locator("#message")).toHaveText(
      "Companion documents finished",
    );

    const savedFiles = (await readdir(targetDir)).filter(
      (name) => !existingFiles.has(name) && !name.endsWith(".crdownload"),
    );

    expect(savedFiles).toContain("1.1 Spec Driven Architecture.md");
    expect(savedFiles.some((name) => /\.(?:mp4|mkv)$/i.test(name))).toBe(false);

    const savedMarkdownName = "1.1 Spec Driven Architecture.md";

    const markdownContents = await readFile(
      join(targetDir, savedMarkdownName || ""),
      "utf8",
    );

    expect(markdownContents).toContain("Architecture checklist.");

    // Verify manual MKV videos-only handoff sets exact video name and .mkv extension.
    const handoffPage = await context.newPage();

    openedPages.push(handoffPage);
    await handoffPage.goto(`chrome-extension://${extensionId}/src/index.html`);

    const mkvPagePromise = context.waitForEvent("page");

    await handoffPage.evaluate(async () => {
      await chrome.runtime.sendMessage({
        type: "open-download",
        download: {
          autoStart: false,
          downloadMode: "videos",
          outputFormat: "mkv",
          segmentConcurrency: 6,
          qualityOptions: [
            {
              label: "720p",
              url: "https://media.example.test/lesson-203/720p/video.m3u8",
            },
          ],
          selectedLabel: "720p",
          selectedQualityUrl:
            "https://media.example.test/lesson-203/720p/video.m3u8",
          sourceUrl:
            "https://training.example/c/ai-workshop/sections/2/lessons/203",
          subtitle: null,
          title: "2.3 Media Workflow",
          url: "https://media.example.test/lesson-203/720p/video.m3u8",
        },
      });
    });

    const mkvPage = await mkvPagePromise;

    openedPages.push(mkvPage);
    await mkvPage.waitForLoadState();

    await expect(mkvPage.locator("#video-title")).toHaveText(
      "2.3 Media Workflow",
    );

    await expect(mkvPage.locator("#filename")).toHaveValue(
      "2.3 Media Workflow.mkv",
    );

    await expect(mkvPage.locator("#concurrency")).toHaveValue("6");
  } finally {
    await serviceWorker
      .evaluate(() =>
        chrome.storage.local.remove([
          "trackDownloadMode",
          "segmentConcurrency",
        ]),
      )
      .catch(() => {});

    for (const openedPage of openedPages) {
      await openedPage.close().catch(() => {});
    }
  }
});
