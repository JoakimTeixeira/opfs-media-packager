import { test, expect } from "../../support/extension.ts";

test("should show subtitle languages and filter selected Topics on the Track page", async ({
  extensionFixture,
}) => {
  const { context, extensionId, serviceWorker } = extensionFixture;

  await serviceWorker.evaluate(async () => {
    await chrome.storage.session.set({
      "track-scan:ui-e2e": {
        id: "ui-e2e",
        title: "Distributed Systems",
        status: "ready",
        nextTopicIndex: 3,
        topics: [
          {
            id: "1",
            url: "https://training.example/courses/a?conteudo=1",
            fileTitle: "1.1 Intro",
            folderPath: ["Sample Section"],
          },
          {
            id: "2",
            url: "https://training.example/courses/a?conteudo=2",
            fileTitle: "2.2 Messaging",
            folderPath: ["Sample Section"],
          },
          {
            id: "3",
            url: "https://training.example/courses/a?conteudo=3",
            fileTitle: "1.3 Storage",
            folderPath: ["Sample Section"],
          },
        ],
        discovered: [
          {
            topicIndex: 0,
            title: "1.1 Intro",
            folderPath: ["Sample Section"],
            url: "https://media.example.net/1/playlist.m3u8",
            qualityOptions: [
              { label: "1080p", url: "https://media.example.net/1/1080.m3u8" },
              { label: "720p", url: "https://media.example.net/1/720.m3u8" },
              { label: "480p", url: "https://media.example.net/1/480.m3u8" },
            ],
            subtitles: [
              {
                url: "https://media.example.net/1/pt.vtt",
                language: "Portuguese",
                label: "pt.vtt",
              },
              {
                url: "https://media.example.net/1/pt-copy.vtt",
                language: " portuguese ",
                label: "pt-copy.vtt",
              },
              {
                url: "https://media.example.net/1/en.vtt",
                language: "English",
                label: "en.vtt",
              },
            ],
          },
          {
            topicIndex: 1,
            title: "2.2 Messaging",
            folderPath: ["Sample Section"],
            url: "https://media.example.net/2/playlist.m3u8",
            qualityOptions: [
              { label: "720p", url: "https://media.example.net/2/720.m3u8" },
            ],
            subtitles: [
              {
                url: "https://media.example.net/2/en.vtt",
                language: "English",
                label: "en.vtt",
              },
            ],
            documents: {
              markdown: "",
              images: [],
              pdfs: [],
              diagrams: [],
              slides: [
                {
                  kind: "slides",
                  url: "https://link.excalidraw.com/readonly/demo-board",
                  title: "Class slides",
                },
                {
                  kind: "slides",
                  url: "https://assets.example/deck-export.pptx.pdf",
                  title: "Presentation export",
                },
              ],
            },
          },
          {
            topicIndex: 2,
            title: "1.3 Storage",
            folderPath: ["Sample Section"],
            url: "https://media.example.net/3/playlist.m3u8",
            qualityOptions: [
              { label: "1080p", url: "https://media.example.net/3/1080.m3u8" },
            ],
            subtitles: [],
          },
        ],
      },
    });
  });

  const page = await context.newPage();

  await page.setViewportSize({ width: 375, height: 812 });

  try {
    await page.goto(
      `chrome-extension://${extensionId}/src/track.html?scan=ui-e2e`,
    );

    await expect(
      page.locator("#topics li:not(.topic-resource-guide)"),
    ).toHaveCount(3);

    await expect(
      page
        .locator("#topics li:not(.topic-resource-guide)")
        .nth(0)
        .locator(".topic-resource[aria-label='Quality options: 3']"),
    ).toBeVisible();

    await expect(
      page
        .locator("#topics li:not(.topic-resource-guide)")
        .nth(0)
        .locator(
          ".topic-resource[aria-label='Subtitles: 2 (Portuguese, English)']",
        ),
    ).toBeVisible();

    await expect(page.locator(".topic-resource-legend")).toContainText("Vid.");

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    ).toBe(false);

    await expect(
      page
        .locator("#topics li:not(.topic-resource-guide)")
        .nth(0)
        .locator(".topic-resources"),
    ).toHaveCSS(
      "grid-template-columns",
      "28px 28px 28px 28px 28px 28px 28px 28px 28px",
    );

    await expect(
      page
        .locator("#topics li:not(.topic-resource-guide)")
        .nth(1)
        .locator(".topic-resource[aria-label='Quality options: 1']"),
    ).toBeVisible();

    await expect(
      page
        .locator("#topics li:not(.topic-resource-guide)")
        .nth(1)
        .locator(".topic-resource[aria-label='Subtitles: 1 (English)']"),
    ).toBeVisible();

    const messagingTopic = page.getByRole("listitem").filter({
      hasText: "2.2 Messaging",
    });

    await expect(
      messagingTopic.getByRole("img", { name: "PDF files: 1" }),
    ).toBeVisible();

    await expect(
      messagingTopic.getByRole("img", { name: "Slide decks: 1" }),
    ).toBeVisible();

    await expect(page.locator("#selection-count")).toHaveText(
      "3 of 3 videos selected",
    );

    await expect(page.locator("#download-all")).toHaveText(
      "Download all 3 topics",
    );

    await page.locator(".topic-select").nth(1).uncheck();

    await expect(page.locator("#selection-count")).toHaveText(
      "2 of 3 videos selected",
    );

    await expect(page.locator("#download-all")).toHaveText(
      "Download 2 selected topics",
    );

    await page.locator("#deselect-all").click();

    await expect(page.locator("#selection-count")).toHaveText(
      "0 of 3 videos selected",
    );

    await expect(page.locator("#download-all")).toBeDisabled();

    await page.locator("#select-all").click();

    await expect(page.locator("#selection-count")).toHaveText(
      "3 of 3 videos selected",
    );

    await expect(page.locator("#download-all")).toBeEnabled();
  } finally {
    await page.close();
  }
});
