import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { test, expect } from "../../support/extension.ts";
import { generateTinyTsSegment } from "./support/download-actions.ts";
import { startMaterialsE2eServer } from "./__mocks__/materials-server.ts";

test("should name supplementary extra videos, notes, and assets with topic sub-ordinals and mark skipped items as already downloaded", async ({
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
      title: "Supplementary Materials Track",
      outputFormat: "mp4",
      trackQualityPreference: "best",
      subtitleDownloadPreference: "none",
      segmentConcurrency: 3,
      completedTopicIndices: [],
      topics: [
        {
          topicIndex: 0,
          title: "1.2 Sample Topic",
          url: `${origin}/video/playlist.m3u8`,
          sourceUrl: `${origin}/c/sample-track/sections/1/lessons/2`,
          kind: "media",
          folderPath: ["(Track) Extra Material"],
          qualityOptions: [
            { label: "720p", url: `${origin}/video/playlist.m3u8` },
          ],
          subtitles: [],
          extraVideos: [
            {
              url: `${origin}/video/live-event.mp4`,
              title: "Reference Guide",
              sourceUrl: `${origin}/c/articles/extra-post`,
              kind: "direct",
              qualityOptions: [],
              subtitles: [],
            },
          ],
          documents: {
            markdown: `# 1.2 Sample Topic\n\nSee [Reference Guide](${origin}/c/articles/extra-post).\n`,
            images: [],
            pdfs: [
              {
                kind: "pdf",
                url: `${origin}/redirect-pdf`,
                sourceUrl: `${origin}/c/articles/extra-post`,
                filename: "Checklist.pdf",
                contentType: "application/pdf",
              },
            ],
            diagrams: [],
            slides: [],
            extraNotes: [
              {
                title: "Reference Guide",
                markdown: "# Reference Guide\n\nSupplementary notes.\n",
                sourceUrl: `${origin}/c/articles/extra-post`,
              },
            ],
          },
        },
      ],
    });

    await setupPage.evaluate(
      async ({ plan1, plan2 }) => {
        await chrome.storage.session.set({
          "track-download:extra-1": plan1,
          "track-download:extra-2": plan2,
        });
      },
      {
        plan1: createPlan(baseUrl),
        plan2: createPlan(baseUrl),
      },
    );

    const downloadPage = await context.newPage();

    try {
      const cdp = await context.newCDPSession(downloadPage);

      await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });

      await downloadPage.goto(
        `chrome-extension://${extensionId}/src/index.html?track=extra-1`,
      );

      await expect(downloadPage.locator("#message")).toHaveText(
        "Track download finished",
        { timeout: 30000 },
      );

      const trackDir = join(
        downloadsDir,
        "HLS Videos",
        "(Track) Extra Material",
      );

      const savedFiles = await readdir(trackDir);

      expect(savedFiles).toContain("1.2 Sample Topic.mp4");

      expect(savedFiles).toContain(
        "1.2.1 Material Extra - Reference Guide.mp4",
      );

      expect(savedFiles).toContain("1.2.1 Material Extra - Reference Guide.md");

      expect(savedFiles).toContain("1.2.1 Material Extra - Checklist.pdf");
      expect(savedFiles).toContain("1.2 Sample Topic.md");

      const firstMarkdown = await readFile(
        join(trackDir, "1.2 Sample Topic.md"),
        "utf8",
      );

      expect(firstMarkdown).toContain(
        "- Vídeo: `1.2 Sample Topic.mp4` (baixado)",
      );

      expect(firstMarkdown).toContain(
        "Baixado como `1.2.1 Material Extra - Reference Guide.mp4`",
      );

      expect(firstMarkdown).toContain(
        "- PDF: `1.2.1 Material Extra - Checklist.pdf` (baixado)",
      );

      // Remove only the main Markdown file so all videos/PDFs stay on disk,
      // then re-run and confirm skipped artifacts are annotated honestly.
      await rm(join(trackDir, "1.2 Sample Topic.md"));

      await downloadPage.goto(
        `chrome-extension://${extensionId}/src/index.html?track=extra-2`,
      );

      await expect(downloadPage.locator("#message")).toHaveText(
        "Track download finished",
        { timeout: 30000 },
      );

      const rerunMarkdown = await readFile(
        join(trackDir, "1.2 Sample Topic.md"),
        "utf8",
      );

      expect(rerunMarkdown).toContain(
        "- Vídeo: `1.2 Sample Topic.mp4` (já baixado)",
      );

      expect(rerunMarkdown).toContain(
        "Já baixado como `1.2.1 Material Extra - Reference Guide.mp4`",
      );

      expect(rerunMarkdown).toContain(
        "- PDF: `1.2.1 Material Extra - Checklist.pdf` (já baixado)",
      );
    } finally {
      await downloadPage.close().catch(() => {});
      await server.close();
    }
  } finally {
    await setupPage.close().catch(() => {});
  }
});
