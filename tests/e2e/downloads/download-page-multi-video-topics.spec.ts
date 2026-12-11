import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test, expect } from "../support/extension.ts";
import { generateTinyTsSegment } from "./support/download-actions.ts";
import { startMaterialsE2eServer } from "./__mocks__/materials-server.ts";

test("should download multi-video and multi-note topics alongside YouTube-only Markdown topics from the same track", async ({
  extensionFixture,
}) => {
  const { context, downloadsDir, extensionId } = extensionFixture;
  const setupPage = await context.newPage();

  await setupPage.goto(`chrome-extension://${extensionId}/src/index.html`);
  const segmentBuffer = await generateTinyTsSegment(setupPage);
  const server = await startMaterialsE2eServer(segmentBuffer);
  const baseUrl = `http://materials.example.test:${server.port}`;
  const excalidrawUrl = `http://e2e.excalidraw.com:${server.port}/s/test-room/scene-1`;

  try {
    const scanId = "e2e-multi-post-scan";

    await setupPage.evaluate(
      async ({ diagramUrl, id, origin }) => {
        await chrome.storage.session.set({
          [`track-scan:${id}`]: {
            id,
            title: "Sample Architecture Track",
            status: "ready",
            rateLimited: false,
            nextTopicIndex: 2,
            currentTopicIndex: null,
            sourceTabId: null,
            startedAt: Date.now(),
            topics: [
              {
                id: "901",
                url: "https://training.example/c/sample-track/sections/1/lessons/901",
                fileTitle: "1.1 Streaming Notes",
                folderPath: ["(Track) Sample Track", "1. Sample Section"],
              },
              {
                id: "902",
                url: "https://training.example/c/sample-track/sections/1/lessons/902",
                fileTitle: "1.2 Workflow Patterns",
                folderPath: ["(Track) Sample Track", "1. Sample Section"],
              },
            ],
            discovered: [
              {
                key: "documents:0",
                url: "",
                host: "",
                title: "1.1 Streaming Notes",
                sourceUrl:
                  "https://training.example/c/sample-track/sections/1/lessons/901",
                kind: "media",
                qualityOptions: [],
                subtitles: [],
                detectedAt: Date.now(),
                folderPath: ["(Track) Sample Track", "1. Sample Section"],
                topicIndex: 0,
                documents: {
                  markdown:
                    "# 1.1 Streaming Notes\n\n**Vídeo:** [Talk](https://www.youtube.com/watch?v=vid22222222)\n\nRepo: https://code.example/ws\n",
                  images: [],
                  pdfs: [],
                  diagrams: [],
                  slides: [],
                },
              },
              {
                key: "multi-pat-1",
                url: `${origin}/video/playlist.m3u8`,
                host: `materials.example.test:${new URL(origin).port}`,
                title: "1.2 Workflow Patterns",
                primaryVideoTitle: "1.2 Reading Group Patterns",
                sourceUrl: "https://training.example/c/events/reading-group",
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
                    key: "multi-pat-2",
                    url: `${origin}/video/playlist.m3u8?v=2`,
                    host: `materials.example.test:${new URL(origin).port}`,
                    title: "1.2 Sample Topic Video",
                    sourceUrl:
                      "https://training.example/c/community/sample-topic",
                    kind: "media",
                    qualityOptions: [
                      {
                        url: `${origin}/video/playlist.m3u8?v=2`,
                        label: "720p",
                      },
                    ],
                    subtitles: [
                      {
                        url: `${origin}/video/mojibake.vtt`,
                        language: "Portuguese",
                        label: "Portuguese",
                      },
                    ],
                  },
                ],
                detectedAt: Date.now(),
                folderPath: ["(Track) Sample Track", "1. Sample Section"],
                topicIndex: 1,
                documents: {
                  markdown: [
                    "# 1.2 Workflow Patterns",
                    "",
                    "[Reading Group](https://training.example/c/events/reading-group)",
                    "",
                    "[Sample Topic](https://training.example/c/community/sample-topic)",
                    "",
                    "[Pattern Notes](https://training.example/c/notes/pattern-notes)",
                    "",
                    `[Diagram](${diagramUrl})`,
                    "",
                  ].join("\n"),
                  images: [
                    {
                      kind: "image",
                      url: `${origin}/redirect-img`,
                      filename: "Pattern Table.png",
                      contentType: "image/png",
                    },
                  ],
                  pdfs: [
                    {
                      kind: "pdf",
                      url: `${origin}/redirect-pdf`,
                      filename: "reference.pdf",
                    },
                  ],
                  diagrams: [
                    {
                      kind: "diagram",
                      url: diagramUrl,
                      title: "Pattern Map",
                    },
                  ],
                  slides: [
                    {
                      kind: "slides",
                      url: `${origin}/files/apostila.pdf`,
                      title: "Reference slides.pdf",
                    },
                  ],
                  extraNotes: [
                    {
                      title: "Sample Topic Video",
                      sourceUrl:
                        "https://training.example/c/community/sample-topic",
                      markdown:
                        "# Sample Topic Video\n\nRepo: [Code](https://code.example/sample-repo)\n",
                    },
                    {
                      title: "Pattern Notes",
                      sourceUrl:
                        "https://training.example/c/notes/pattern-notes",
                      markdown: "# Pattern Notes\n\nComparison notes.\n",
                    },
                  ],
                },
              },
            ],
          },
        });
      },
      { diagramUrl: excalidrawUrl, id: scanId, origin: baseUrl },
    );

    const trackPage = await context.newPage();
    const cdp = await context.newCDPSession(setupPage);

    await cdp.send("Browser.setDownloadBehavior", { behavior: "default" });

    try {
      await trackPage.goto(
        `chrome-extension://${extensionId}/src/track.html?scan=${scanId}`,
      );

      await expect(trackPage.locator("#selection-count")).toHaveText(
        "2 of 2 topics selected",
      );

      await expect(
        trackPage
          .locator("#topics li:not(.topic-resource-guide)")
          .nth(1)
          .locator(".topic-resource[aria-label='Videos: 2']"),
      ).toBeVisible();

      await expect(
        trackPage
          .locator("#topics li:not(.topic-resource-guide)")
          .nth(1)
          .locator(".topic-resource[aria-label='Subtitles: 1 (Portuguese)']"),
      ).toBeVisible();

      await expect(
        trackPage
          .locator("#topics li:not(.topic-resource-guide)")
          .nth(1)
          .locator(".topic-resource[aria-label='Markdown files: 3']"),
      ).toBeVisible();

      await expect(
        trackPage
          .locator("#topics li:not(.topic-resource-guide)")
          .nth(1)
          .locator(".topic-resource[aria-label='PDF files: 1']"),
      ).toBeVisible();

      await expect(
        trackPage
          .locator("#topics li:not(.topic-resource-guide)")
          .nth(1)
          .locator(".topic-resource[aria-label='Slide decks: 0']"),
      ).toHaveCount(1);

      await expect(
        trackPage
          .locator("#topics li:not(.topic-resource-guide)")
          .nth(1)
          .locator(".topic-resource[aria-label='Slide decks: 0']"),
      ).toBeHidden();

      const resourceIconShapes = await trackPage
        .locator("#topics li:not(.topic-resource-guide)")
        .nth(1)
        .locator(
          ".topic-resource:is(.resource-pdf, .resource-subtitle, .resource-markdown)",
        )
        .evaluateAll((resources) =>
          resources.map((resource) =>
            Array.from(resource.querySelectorAll("path"), (path) =>
              path.getAttribute("d"),
            ).join(" "),
          ),
        );

      expect(new Set(resourceIconShapes).size).toBe(3);

      await expect(
        trackPage
          .locator("#topics li:not(.topic-resource-guide)")
          .nth(1)
          .locator(".topic-resource[aria-label='Images: 1']"),
      ).toBeVisible();

      await expect(
        trackPage
          .locator("#topics li:not(.topic-resource-guide)")
          .nth(1)
          .locator(".topic-resource[aria-label='Diagrams: 1']"),
      ).toBeVisible();

      const queuePagePromise = context.waitForEvent("page");

      await trackPage.click("#download-all");
      const queuePage = await queuePagePromise;

      try {
        await expect(queuePage.locator("#message")).toHaveText(
          "Track download finished",
          { timeout: 30000 },
        );

        const topicFolder = join(
          downloadsDir,
          "HLS Videos",
          "(Track) Sample Track",
          "1. Sample Section",
        );

        const files = await readdir(topicFolder);

        expect(files).toContain("1.1 Streaming Notes.md");
        expect(files).toContain("1.2 Reading Group Patterns.mp4");
        expect(files).toContain("1.2 Reading Group Patterns.vtt");

        expect(files).toContain(
          "1.2.1 Material Extra - Sample Topic Video.mp4",
        );

        expect(files).toContain(
          "1.2.1 Material Extra - Sample Topic Video.vtt",
        );

        expect(files).toContain("1.2.1 Material Extra - Sample Topic Video.md");

        expect(files).toContain("1.2.2 Material Extra - Pattern Notes.md");
        expect(files).toContain("1.2 Pattern Table.png");
        expect(files).toContain("1.2 Pattern Map.svg");
        expect(files).toContain("1.2 Workflow Patterns.md");

        const videoReferenceMarkdown = await readFile(
          join(topicFolder, "1.1 Streaming Notes.md"),
          "utf8",
        );

        expect(videoReferenceMarkdown).toContain(
          "**Vídeo:** [Talk](https://www.youtube.com/watch?v=vid22222222)",
        );

        const supplementaryMarkdown = await readFile(
          join(topicFolder, "1.2.1 Material Extra - Sample Topic Video.md"),
          "utf8",
        );

        expect(supplementaryMarkdown).toContain(
          "[Code](https://code.example/sample-repo)",
        );

        const topicMarkdown = await readFile(
          join(topicFolder, "1.2 Workflow Patterns.md"),
          "utf8",
        );

        expect(topicMarkdown).toContain(
          "[Reading Group](https://training.example/c/events/reading-group) — Baixado como `1.2 Reading Group Patterns.mp4`",
        );

        expect(topicMarkdown).toContain(
          "[Sample Topic](https://training.example/c/community/sample-topic) — Baixado como `1.2.1 Material Extra - Sample Topic Video.mp4`",
        );

        expect(topicMarkdown).toContain(
          "[Pattern Notes](https://training.example/c/notes/pattern-notes) — Baixado como `1.2.2 Material Extra - Pattern Notes.md`",
        );

        expect(topicMarkdown).toContain(
          "- Nota: `1.2.1 Material Extra - Sample Topic Video.md` (baixado)",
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
