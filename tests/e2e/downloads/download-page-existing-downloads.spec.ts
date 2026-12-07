import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, expect } from "../support/extension.ts";
import { generateTinyTsSegment } from "./support/download-actions.ts";
import { startMaterialsE2eServer } from "./__mocks__/materials-server.ts";

test("should skip already-downloaded videos, subtitles, and materials on playlist re-download while restoring deleted files", async ({
  extensionFixture,
}) => {
  test.setTimeout(90000);
  const { context, downloadsDir, extensionId } = extensionFixture;
  const setupPage = await context.newPage();

  try {
    await setupPage.goto(`chrome-extension://${extensionId}/src/index.html`);
    const segmentBuffer = await generateTinyTsSegment(setupPage);
    const server = await startMaterialsE2eServer(segmentBuffer);
    const baseUrl = `http://materials.example.test:${server.port}`;

    const createPlan = (origin: string) => ({
      title: "Skip Existing Course",
      outputFormat: "mp4",
      trackQualityPreference: "best",
      subtitleDownloadPreference: "include",
      segmentConcurrency: 3,
      completedTopicIndices: [],
      topics: [
        {
          topicIndex: 0,
          title: "1.1 Intro",
          url: `${origin}/video/playlist.m3u8`,
          sourceUrl: `${origin}/c/skip/sections/1/lessons/1`,
          kind: "media",
          folderPath: ["(Track) Skip Existing"],
          qualityOptions: [
            { label: "720p", url: `${origin}/video/playlist.m3u8` },
          ],
          subtitles: [
            {
              url: `${origin}/video/mojibake.vtt`,
              language: "Portuguese",
              label: "Portuguese",
            },
          ],
          documents: {
            markdown: "# 1.1 Intro\n\nConteudo.\n",
            images: [
              {
                kind: "image",
                url: `${origin}/redirect-img`,
                filename: "diagram.png",
                contentType: "image/png",
              },
            ],
            pdfs: [],
            diagrams: [],
            slides: [],
          },
        },
        {
          topicIndex: 1,
          title: "1.2 Direct Event",
          url: `${origin}/video/live-event.mp4`,
          sourceUrl: `${origin}/c/skip/sections/1/lessons/2`,
          kind: "direct",
          folderPath: ["(Track) Skip Existing"],
          qualityOptions: [],
          subtitles: [],
          documents: {
            markdown: "# 1.2 Direct Event\n\nResumo.\n",
            images: [],
            pdfs: [],
            diagrams: [],
            slides: [],
          },
        },
      ],
    });

    await setupPage.evaluate(
      async ({ plan1, plan2, plan3 }) => {
        await chrome.storage.session.set({
          "track-download:skip-1": plan1,
          "track-download:skip-2": plan2,
          "track-download:skip-3": plan3,
        });
      },
      {
        plan1: createPlan(baseUrl),
        plan2: createPlan(baseUrl),
        plan3: createPlan(baseUrl),
      },
    );

    const downloadPage = await context.newPage();

    try {
      const cdp = await context.newCDPSession(downloadPage);

      await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });

      await downloadPage.goto(
        `chrome-extension://${extensionId}/src/index.html?track=skip-1`,
      );

      await expect(downloadPage.locator("#message")).toHaveText(
        "Track download finished",
        { timeout: 30000 },
      );

      const trackDir = join(
        downloadsDir,
        "HLS Videos",
        "(Track) Skip Existing",
      );

      const firstRunFiles = await readdir(trackDir);

      expect(firstRunFiles).toContain("1.1 Intro.mp4");
      expect(firstRunFiles).toContain("1.1 Intro.vtt");
      expect(firstRunFiles).toContain("1.1 Intro.md");
      expect(firstRunFiles).toContain("1.1 diagram.png");
      expect(firstRunFiles).toContain("1.2 Direct Event.mp4");
      expect(firstRunFiles).toContain("1.2 Direct Event.md");

      const segHitsBefore = server.hitCount("seg0");
      const vttHitsBefore = server.hitCount("vtt");
      const imgHitsBefore = server.hitCount("image");
      const directHitsBefore = server.hitCount("direct-mp4");

      expect(segHitsBefore).toBe(1);
      expect(vttHitsBefore).toBeGreaterThanOrEqual(1);
      expect(imgHitsBefore).toBe(1);
      expect(directHitsBefore).toBe(1);

      // Re-run the playlist with a fresh course plan: every existing file must be skipped!
      await downloadPage.goto(
        `chrome-extension://${extensionId}/src/index.html?track=skip-2`,
      );

      await expect(downloadPage.locator("#message")).toHaveText(
        "Track download finished",
        { timeout: 15000 },
      );

      await expect(downloadPage.locator("#track-download-note")).toHaveText(
        "2 topics already downloaded (skipped).",
      );

      expect(server.hitCount("seg0")).toBe(segHitsBefore);
      expect(server.hitCount("vtt")).toBe(vttHitsBefore);
      expect(server.hitCount("image")).toBe(imgHitsBefore);
      expect(server.hitCount("direct-mp4")).toBe(directHitsBefore);

      const secondRunFiles = await readdir(trackDir);

      expect(secondRunFiles).toEqual(firstRunFiles);

      // Delete only the VTT subtitle and re-run: video stays skipped, only VTT is fetched!
      await rm(join(trackDir, "1.1 Intro.vtt"));

      await expect(async () => {
        const items = await setupPage.evaluate(() =>
          chrome.downloads.search({ state: "complete", exists: true }),
        );

        expect(
          items.some((item) =>
            (item.filename || "").toLowerCase().endsWith("1.1 intro.vtt"),
          ),
        ).toBe(false);
      }).toPass({ timeout: 25000 });

      await downloadPage.goto(
        `chrome-extension://${extensionId}/src/index.html?track=skip-3`,
      );

      await expect(downloadPage.locator("#message")).toHaveText(
        "Track download finished",
        { timeout: 15000 },
      );

      expect(server.hitCount("seg0")).toBe(segHitsBefore);
      expect(server.hitCount("image")).toBe(imgHitsBefore);
      expect(server.hitCount("direct-mp4")).toBe(directHitsBefore);
      expect(server.hitCount("vtt")).toBeGreaterThan(vttHitsBefore);

      const thirdRunFiles = await readdir(trackDir);

      expect(thirdRunFiles).toContain("1.1 Intro.vtt");

      // Individual document re-download skips already-saved images without creating "(1)" copies,
      // and when Chrome uniquifies a filename, Markdown points to Chrome's actual saved name.
      await setupPage.evaluate(
        async ({ origin }) => {
          await chrome.storage.session.set({
            "download-request:single-dup-1": {
              url: "",
              selectedQualityUrl: "",
              title: "1.4 Repeat Docs",
              downloadMode: "documents",
              documents: {
                markdown: `# 1.4 Repeat Docs\n\n![](${origin}/redirect-img?X-Amz-Signature=one)\n`,
                images: [
                  {
                    kind: "image",
                    url: `${origin}/redirect-img?X-Amz-Signature=one`,
                    filename: "diagram.png",
                    contentType: "image/png",
                  },
                ],
                pdfs: [],
                diagrams: [],
                slides: [],
              },
            },
            "download-request:single-dup-2": {
              url: "",
              selectedQualityUrl: "",
              title: "1.4 Repeat Docs",
              downloadMode: "documents",
              documents: {
                markdown: `# 1.4 Repeat Docs\n\n![](${origin}/redirect-img?X-Amz-Signature=two)\n`,
                images: [
                  {
                    kind: "image",
                    url: `${origin}/redirect-img?X-Amz-Signature=two`,
                    filename: "diagram.png",
                    contentType: "image/png",
                  },
                ],
                pdfs: [],
                diagrams: [],
                slides: [],
              },
            },
            "download-request:single-uniq-1": {
              url: "",
              selectedQualityUrl: "",
              title: "1.5 Uniquify Docs",
              downloadMode: "documents",
              documents: {
                markdown: `# 1.5 Uniquify Docs\n\n![](${origin}/redirect-img?X-Amz-Signature=three)\n`,
                images: [
                  {
                    kind: "image",
                    url: `${origin}/redirect-img?X-Amz-Signature=three`,
                    filename: "diagram.png",
                    contentType: "image/png",
                  },
                ],
                pdfs: [],
                diagrams: [],
                slides: [],
              },
            },
          });
        },
        { origin: baseUrl },
      );

      const singleDir = join(downloadsDir, "HLS Videos");

      await downloadPage.goto(
        `chrome-extension://${extensionId}/src/index.html?download-request=single-dup-1`,
      );

      await expect(downloadPage.locator("#message")).toHaveText(
        "Companion documents finished",
        { timeout: 15000 },
      );

      const hitsAfterFirstSingle = server.hitCount("image");

      const firstSingleMarkdown = await readFile(
        join(singleDir, "1.4 Repeat Docs.md"),
        "utf8",
      );

      expect(firstSingleMarkdown).toContain("— Baixado como `1.4 diagram.png`");

      await downloadPage.goto(
        `chrome-extension://${extensionId}/src/index.html?download-request=single-dup-2`,
      );

      await expect(downloadPage.locator("#message")).toHaveText(
        "Companion documents finished",
        { timeout: 15000 },
      );

      expect(server.hitCount("image")).toBe(hitsAfterFirstSingle);

      const singleFilesAfterRepeat = await readdir(singleDir);

      expect(singleFilesAfterRepeat).not.toContain("1.4 diagram (1).png");
      expect(singleFilesAfterRepeat).not.toContain("1.4 Repeat Docs (1).md");

      await writeFile(
        join(singleDir, "1.5 diagram.png"),
        "existing-placeholder",
      );

      await downloadPage.goto(
        `chrome-extension://${extensionId}/src/index.html?download-request=single-uniq-1`,
      );

      await expect(downloadPage.locator("#message")).toHaveText(
        "Companion documents finished",
        { timeout: 15000 },
      );

      const singleFilesAfterUniq = await readdir(singleDir);

      expect(singleFilesAfterUniq).toContain("1.5 diagram (1).png");

      const uniquifiedMarkdown = await readFile(
        join(singleDir, "1.5 Uniquify Docs.md"),
        "utf8",
      );

      expect(uniquifiedMarkdown).toContain(
        "— Baixado como `1.5 diagram (1).png`",
      );
    } finally {
      await downloadPage.close().catch(() => {});
      await server.close();
    }
  } finally {
    await setupPage.close().catch(() => {});
  }
});
