import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test, expect } from "../../support/extension.ts";
import { generateTinyTsSegment } from "./support/download-actions.ts";
import { DIRECT_MP4_E2E_BYTES } from "./__fixtures__/download-data.ts";
import { startMaterialsE2eServer } from "./__mocks__/materials-server.ts";

test("should download a topic with a primary HLS video, subtitle, and linked direct MP4 event video without FFmpeg remux", async ({
  extensionFixture,
}) => {
  const { context, downloadsDir, extensionId } = extensionFixture;
  const setupPage = await context.newPage();

  await setupPage.goto(`chrome-extension://${extensionId}/src/index.html`);
  const segmentBuffer = await generateTinyTsSegment(setupPage);
  const server = await startMaterialsE2eServer(segmentBuffer);
  const baseUrl = `http://materials.example.test:${server.port}`;

  try {
    const scanId = "e2e-direct-mp4-scan";
    const liveEventUrl = `${baseUrl}/c/community-events/session-alpha`;

    await setupPage.evaluate(
      async ({ eventUrl, id, origin }) => {
        await chrome.storage.session.set({
          [`track-scan:${id}`]: {
            id,
            title: "Sample Track",
            status: "ready",
            rateLimited: false,
            nextTopicIndex: 1,
            currentTopicIndex: null,
            sourceTabId: null,
            startedAt: Date.now(),
            topics: [
              {
                id: "5001",
                url: `${origin}/c/sample-track/sections/1/lessons/5001`,
                fileTitle: "1.1 Topic Overview",
                folderPath: ["(Track) Sample Track", "1. Introduction"],
              },
            ],
            discovered: [
              {
                key: "primary-hls-5001",
                url: `${origin}/video/playlist.m3u8`,
                host: `materials.example.test:${new URL(origin).port}`,
                title: "1.1 Topic Overview",
                primaryVideoTitle: "1.1 Topic Overview",
                sourceUrl: `${origin}/c/sample-track/sections/1/lessons/5001`,
                kind: "media",
                qualityOptions: [
                  { url: `${origin}/video/playlist.m3u8`, label: "720p" },
                ],
                subtitles: [
                  {
                    url: `${origin}/video/mojibake.vtt`,
                    language: "Portuguese",
                    label: "Portuguese",
                  },
                ],
                extraVideos: [
                  {
                    key: `${origin}/video/live-event.mp4`,
                    url: `${origin}/video/live-event.mp4`,
                    host: `materials.example.test:${new URL(origin).port}`,
                    title: "1.1 Sample Session",
                    sourceUrl: eventUrl,
                    kind: "direct",
                    qualityOptions: [
                      {
                        url: `${origin}/video/live-event.mp4`,
                        label: "Original MP4",
                      },
                    ],
                    subtitles: [],
                  },
                ],
                detectedAt: Date.now(),
                folderPath: ["(Track) Sample Track", "1. Introduction"],
                topicIndex: 0,
                documents: {
                  markdown: [
                    "# 1.1 Topic Overview",
                    "",
                    `[Session 1](${eventUrl})`,
                    "",
                  ].join("\n"),
                  images: [
                    {
                      kind: "image",
                      url: `${origin}/redirect-img`,
                      filename: "overview.png",
                      contentType: "image/png",
                    },
                  ],
                  pdfs: [],
                  diagrams: [],
                  slides: [],
                  extraNotes: [
                    {
                      title: "Sample Session",
                      sourceUrl: eventUrl,
                      markdown: "# Sample Session\n\nSession summary.\n",
                    },
                  ],
                },
              },
            ],
          },
        });
      },
      { eventUrl: liveEventUrl, id: scanId, origin: baseUrl },
    );

    const trackPage = await context.newPage();
    const cdp = await context.newCDPSession(setupPage);

    await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });

    try {
      await trackPage.goto(
        `chrome-extension://${extensionId}/src/track.html?scan=${scanId}`,
      );

      await expect(
        trackPage.locator(".topic-resource[aria-label='Videos: 2']").first(),
      ).toBeVisible();

      await expect(
        trackPage
          .locator(".topic-resource[aria-label='Subtitles: 1 (Portuguese)']")
          .first(),
      ).toBeVisible();

      await expect(
        trackPage.locator(".topic-resource[aria-label='Images: 1']").first(),
      ).toBeVisible();

      const queuePagePromise = context.waitForEvent("page");

      await trackPage.click("#download-all");
      const queuePage = await queuePagePromise;

      try {
        await expect(queuePage.locator("#message")).toHaveText(
          "Track download finished",
          { timeout: 30000 },
        );

        expect(server.hitCount("direct-mp4")).toBe(1);

        const topicFolder = join(
          downloadsDir,
          "HLS Videos",
          "(Track) Sample Track",
          "1. Introduction",
        );

        const files = await readdir(topicFolder);

        expect(files).toContain("1.1 Topic Overview.mp4");
        expect(files).toContain("1.1 Topic Overview.vtt");
        expect(files).toContain("1.1.1 Material Extra - Sample Session.mp4");
        expect(files).toContain("1.1.1 Material Extra - Sample Session.md");
        expect(files).toContain("1.1 overview.png");
        expect(files).toContain("1.1 Topic Overview.md");

        const directMp4 = await readFile(
          join(topicFolder, "1.1.1 Material Extra - Sample Session.mp4"),
        );

        expect(directMp4.equals(DIRECT_MP4_E2E_BYTES)).toBe(true);

        const topicMarkdown = await readFile(
          join(topicFolder, "1.1 Topic Overview.md"),
          "utf8",
        );

        expect(topicMarkdown).toContain(
          `[Session 1](${liveEventUrl}) — Baixado como \`1.1.1 Material Extra - Sample Session.mp4\``,
        );

        expect(topicMarkdown).toContain(
          "- Nota: `1.1.1 Material Extra - Sample Session.md` (baixado)",
        );
      } finally {
        await queuePage.close().catch(() => {});
      }
    } finally {
      await trackPage.close().catch(() => {});
    }
  } finally {
    await setupPage.close().catch(() => {});
    await server.close();
  }
});
