import { test, expect } from "../../support/extension.ts";
import { generateTinyTsSegment } from "./support/download-actions.ts";

test("should show each selected Track resource and update per-file and overall percentages", async ({
  extensionFixture,
}) => {
  const { context, extensionId } = extensionFixture;
  const setupPage = await context.newPage();
  const trackId = "e2e-resource-progress";

  try {
    await setupPage.goto(`chrome-extension://${extensionId}/src/index.html`);
    const segmentBuffer = await generateTinyTsSegment(setupPage);

    const gate: { releasePaused: (() => void) | null; paused: boolean } = {
      releasePaused: null,
      paused: false,
    };

    const pausedSignal = new Promise<void>((resolve) => {
      gate.releasePaused = resolve;
    });

    await context.route(
      "https://resource-course.example.test/**",
      async (route) => {
        const url = route.request().url();

        if (url.endsWith("/video.m3u8")) {
          await route.fulfill({
            status: 200,
            contentType: "application/vnd.apple.mpegurl",
            body: "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXTINF:0.1,\nseg0.ts\n#EXTINF:0.1,\nseg1.ts\n#EXT-X-ENDLIST\n",
          });

          return;
        }

        if (url.endsWith("/seg0.ts")) {
          await route.fulfill({
            status: 200,
            contentType: "video/mp2t",
            body: segmentBuffer,
          });

          return;
        }

        if (url.endsWith("/seg1.ts") && !gate.paused) {
          gate.paused = true;
          await pausedSignal;
        }

        if (url.endsWith("/seg1.ts")) {
          await route.fulfill({
            status: 200,
            contentType: "video/mp2t",
            body: segmentBuffer,
          });

          return;
        }

        if (url.endsWith("/subtitle.vtt")) {
          await route.fulfill({
            status: 200,
            contentType: "text/vtt",
            body: "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nSample caption.\n",
          });

          return;
        }

        if (url.endsWith("/guide.pdf")) {
          await route.fulfill({
            status: 200,
            contentType: "application/pdf",
            body: "%PDF-1.4\n% sample fixture\n%%EOF",
          });

          return;
        }

        if (url.endsWith("/diagram.png")) {
          await route.fulfill({
            status: 200,
            contentType: "image/png",
            body: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
          });

          return;
        }

        if (url.endsWith("/notes.txt")) {
          await route.fulfill({
            status: 200,
            contentType: "text/plain",
            body: "Anonymized companion note.",
          });

          return;
        }

        await route.fulfill({ status: 404, body: "Not Found" });
      },
    );

    await setupPage.evaluate(async (id) => {
      const videoUrl = "https://resource-course.example.test/lesson/video.m3u8";

      await chrome.storage.session.set({
        [`track-download:${id}`]: {
          title: "Sample Track",
          outputFormat: "mkv",
          trackQualityPreference: "best",
          subtitleDownloadPreference: "include",
          segmentConcurrency: 1,
          completedTopicIndices: [],
          topics: [
            {
              topicIndex: 0,
              title: "1.1 Sample lesson",
              url: videoUrl,
              sourceUrl: "https://training.example/course/lessons/one",
              folderPath: ["(Track) Sample Track"],
              qualityOptions: [{ label: "720p", url: videoUrl }],
              subtitles: [
                {
                  url: "https://resource-course.example.test/lesson/subtitle.vtt",
                  language: "English",
                  label: "English",
                },
              ],
              documents: {
                markdown: "# Sample lesson\n",
                pdfs: [
                  {
                    kind: "pdf",
                    url: "https://resource-course.example.test/lesson/guide.pdf",
                    filename: "guide.pdf",
                  },
                ],
                images: [
                  {
                    kind: "image",
                    url: "https://resource-course.example.test/lesson/diagram.png",
                    filename: "diagram.png",
                  },
                ],
                files: [
                  {
                    kind: "txt",
                    url: "https://resource-course.example.test/lesson/notes.txt",
                    filename: "notes.txt",
                  },
                ],
                diagrams: [],
                slides: [],
                extraNotes: [],
              },
            },
          ],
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

      await expect(downloadPage.locator("#track-resources")).toBeVisible();
      await expect(downloadPage.locator(".track-resource-row")).toHaveCount(6);

      await expect(downloadPage.locator("#video-title")).toHaveText(
        "Sample Track",
      );

      await expect(downloadPage.locator(".track-resource-row")).toContainText([
        "1.1 Sample lesson Video",
        "1.1 Sample lesson · English Subtitle",
        "1.1 Sample lesson Markdown",
        "1.1 guide.pdf PDF",
        "1.1 diagram.png Image",
        "1.1 notes.txt Document",
      ]);

      await expect(downloadPage.locator("#track-resource-count")).toHaveText(
        "0 of 6 resources complete",
      );

      await expect(downloadPage.locator("#skip-video")).toBeVisible({
        timeout: 15000,
      });

      await expect(
        downloadPage.locator('[data-resource-id="topic-0-video-0"] progress'),
      ).toHaveJSProperty("value", 50);

      await expect(
        downloadPage.locator("#track-overall-progress-bar"),
      ).toHaveJSProperty("value", 8);

      gate.releasePaused?.();

      await expect(downloadPage.locator("#message")).toHaveText(
        "Track download finished",
        { timeout: 30000 },
      );

      await expect(downloadPage.locator("#track-resource-count")).toHaveText(
        "6 of 6 resources complete",
      );

      await expect(downloadPage.locator("#track-overall-label")).toHaveText(
        "Track progress · 100%",
      );

      await expect(downloadPage.locator("#video-title")).toHaveText(
        "Sample Track",
      );

      await expect(downloadPage.locator("#track-resources")).toHaveAttribute(
        "data-track-state",
        "completed",
      );

      await expect(downloadPage.locator(".status")).toHaveAttribute(
        "data-tone",
        "success",
      );
    } finally {
      await downloadPage.close().catch(() => {});
    }
  } finally {
    await setupPage.close().catch(() => {});
    await context.unroute("https://resource-course.example.test/**");
  }
});
