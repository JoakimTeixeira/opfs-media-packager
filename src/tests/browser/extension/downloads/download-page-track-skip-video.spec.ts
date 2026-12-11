import { readdir } from "node:fs/promises";
import { expect, test } from "../../support/extension.ts";
import { generateTinyTsSegment } from "./support/download-actions.ts";

test("should skip the active Track video and continue with the next topic", async ({
  extensionFixture,
}) => {
  const { context, downloadsDir, extensionId } = extensionFixture;
  const setupPage = await context.newPage();
  const trackId = "e2e-skip-video";

  try {
    await setupPage.goto(`chrome-extension://${extensionId}/src/index.html`);
    const segmentBuffer = await generateTinyTsSegment(setupPage);
    const requestedSegments: string[] = [];

    const gate: { releasePaused: (() => void) | null; paused: boolean } = {
      releasePaused: null,
      paused: false,
    };

    const pausedSignal = new Promise<void>((resolve) => {
      gate.releasePaused = resolve;
    });

    await context.route(
      "https://skip-course.example.test/**",
      async (route) => {
        const url = route.request().url();

        if (url.endsWith("/video.m3u8")) {
          await route.fulfill({
            status: 200,
            contentType: "application/vnd.apple.mpegurl",
            body: "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXTINF:0.1,\nseg0.ts\n#EXT-X-ENDLIST\n",
          });

          return;
        }

        if (url.includes("/lesson-0/") && !gate.paused) {
          gate.paused = true;
          await pausedSignal;
          await route.abort("aborted").catch(() => {});

          return;
        }

        if (url.endsWith("/seg0.ts")) {
          requestedSegments.push(new URL(url).pathname);

          await route.fulfill({
            status: 200,
            contentType: "video/mp2t",
            body: segmentBuffer,
          });

          return;
        }

        await route.fulfill({ status: 404, body: "Not Found" });
      },
    );

    await setupPage.evaluate(async (id) => {
      const makeTopic = (index: number) => ({
        topicIndex: index,
        title: `1.${index + 1} Topic ${index + 1}`,
        url: `https://skip-course.example.test/lesson-${index}/video.m3u8`,
        sourceUrl: `https://training.example/course/lessons/${index + 1}`,
        folderPath: ["(Track) Skip Video"],
        qualityOptions: [
          {
            label: "1080p (1920×1080)",
            url: `https://skip-course.example.test/lesson-${index}/video.m3u8`,
          },
        ],
        subtitles: [],
      });

      await chrome.storage.session.set({
        [`track-download:${id}`]: {
          title: "Skip Video Course",
          outputFormat: "mkv",
          trackQualityPreference: "best",
          subtitleDownloadPreference: "none",
          segmentConcurrency: 1,
          completedTopicIndices: [],
          topics: [makeTopic(0), makeTopic(1)],
        },
      });
    }, trackId);

    const downloadPage = await context.newPage();
    const cdp = await context.newCDPSession(downloadPage);

    await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });

    try {
      await downloadPage.goto(
        `chrome-extension://${extensionId}/src/index.html?track=${trackId}`,
      );

      await expect(downloadPage.locator("#skip-video")).toBeVisible({
        timeout: 15000,
      });

      await downloadPage.click("#skip-video");
      gate.releasePaused?.();

      await expect(downloadPage.locator("#message")).toHaveText(
        "Track download finished",
        { timeout: 30000 },
      );

      await expect(downloadPage.locator("#details")).toContainText(
        "1 video skipped by request",
      );

      await expect(downloadPage.locator("#track-download-note")).toContainText(
        "1 video skipped by request",
      );

      expect(requestedSegments).toEqual(["/lesson-1/seg0.ts"]);

      const savedFiles = (await readdir(downloadsDir, { recursive: true })).map(
        (entry) => entry.replaceAll("\\", "/"),
      );

      expect(savedFiles).toContain(
        "HLS Videos/(Track) Skip Video/1.2 Topic 2.mkv",
      );

      expect(savedFiles).not.toContain(
        "HLS Videos/(Track) Skip Video/1.1 Topic 1.mkv",
      );
    } finally {
      await downloadPage.close().catch(() => {});
    }
  } finally {
    await setupPage.close().catch(() => {});
    await context.unroute("https://skip-course.example.test/**");
  }
});
