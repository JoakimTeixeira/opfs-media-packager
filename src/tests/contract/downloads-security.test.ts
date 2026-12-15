import {
  repositoryRoot as root,
  repositoryPath as rootPath,
} from "../support/repository.ts";
import { test, assert } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative as relativePath } from "node:path";
import { collectIndexedDocumentation } from "../../../scripts/project-documents.ts";

async function listTextFiles(
  directory: string,
  skipDirs: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    const full = join(directory, entry.name);
    const relativeFilePath = relativePath(rootPath, full);

    if (skipDirs.has(entry.name) || skipDirs.has(relativeFilePath)) {
      continue;
    }

    if (entry.isDirectory()) {
      results.push(...(await listTextFiles(full, skipDirs)));
      continue;
    }

    if (
      [
        ".js",
        ".mjs",
        ".ts",
        ".mts",
        ".html",
        ".css",
        ".scss",
        ".json",
        ".md",
      ].includes(extname(entry.name))
    ) {
      results.push(full);
    }
  }

  return results;
}

test("should keep page-originated data behind a validated message and URL boundary", async () => {
  const backgroundRuntime = await readFile(
    new URL("src/background/runtime-message-router.ts", root),
    "utf8",
  );

  const backgroundPageBridge = await readFile(
    new URL("src/background/page-media-bridge.ts", root),
    "utf8",
  );

  const backgroundFrameValidation = await readFile(
    new URL("src/background/background-helpers.ts", root),
    "utf8",
  );

  const backgroundScanValidation = await readFile(
    new URL("src/background/track-scan-message-handlers.ts", root),
    "utf8",
  );

  const backgroundDownloadHandlers = await readFile(
    new URL("src/background/download-request-message-handlers.ts", root),
    "utf8",
  );

  const backgroundFrameHandlers = await readFile(
    new URL("src/background/frame-document-message-handlers.ts", root),
    "utf8",
  );

  const exportFrameService = await readFile(
    new URL("src/background/export-frame-service.ts", root),
    "utf8",
  );

  const mediaRequest = await readFile(
    new URL("src/lib/media/media-request.ts", root),
    "utf8",
  );

  const content = await readFile(new URL("src/content.ts", root), "utf8");

  const contentBridge = await readFile(
    new URL("src/content/window-bridge.ts", root),
    "utf8",
  );

  const contentRuntimeMessages = await readFile(
    new URL("src/content/runtime-messages.ts", root),
    "utf8",
  );

  const app = await readFile(new URL("src/app.ts", root), "utf8");

  const trackDownloadRules = await readFile(
    new URL("src/app/track-download-rules.ts", root),
    "utf8",
  );

  const trackTopicQueue = await readFile(
    new URL("src/app/track-topic-queue.ts", root),
    "utf8",
  );

  const topicDocumentDownload = await readFile(
    new URL("src/app/topic-document-download.ts", root),
    "utf8",
  );

  const popupDownload = await readFile(
    new URL("src/popup/download.ts", root),
    "utf8",
  );

  const popupRender = await readFile(
    new URL("src/popup/render.ts", root),
    "utf8",
  );

  const segmentDownload = await readFile(
    new URL("src/app/segment-download.ts", root),
    "utf8",
  );

  const segmentDownloadPolicy = await readFile(
    new URL("src/app/segment-download-policy.ts", root),
    "utf8",
  );

  const sourceMedia = await readFile(
    new URL("src/app/source-media.ts", root),
    "utf8",
  );

  const popup = await readFile(new URL("src/popup.ts", root), "utf8");
  const trackPage = await readFile(new URL("src/track.ts", root), "utf8");

  const pageTrackProbe = await readFile(
    new URL("src/page-track-probe.ts", root),
    "utf8",
  );

  const pageSubtitleRecords = await readFile(
    new URL("src/page-track-probe/subtitle-records.ts", root),
    "utf8",
  );

  const pageTopicPayload = await readFile(
    new URL("src/page-track-probe/topic-payload.ts", root),
    "utf8",
  );

  const pageLinkedResolver = await readFile(
    new URL("src/page-track-probe/linked-page-resolver.ts", root),
    "utf8",
  );

  const pageOriginRequests = await readFile(
    new URL("src/page-track-probe/origin-requests.ts", root),
    "utf8",
  );

  const pageMediaFetch = await readFile(
    new URL("src/page-track-probe/page-media-fetch.ts", root),
    "utf8",
  );

  const genericTopicProbe = await readFile(
    new URL("src/page-track-probe/generic-topic-api-probe.ts", root),
    "utf8",
  );

  const topicPageFallback = await readFile(
    new URL("src/page-track-probe/topic-page-fallback.ts", root),
    "utf8",
  );

  const pageProbeBatch = await readFile(
    new URL("src/page-track-probe/topic-probe-batch.ts", root),
    "utf8",
  );

  const pageProbeNetworkCode = [
    pageTrackProbe,
    pageLinkedResolver,
    pageOriginRequests,
    pageMediaFetch,
    genericTopicProbe,
    topicPageFallback,
  ].join("\n");

  const backgroundSecurityBoundary = [
    backgroundRuntime,
    backgroundPageBridge,
    backgroundFrameValidation,
    backgroundScanValidation,
  ].join("\n");

  assert.match(backgroundSecurityBoundary, /isTrustedExtensionSender/);
  assert.match(backgroundSecurityBoundary, /isTrustedTrackSender/);
  assert.match(backgroundSecurityBoundary, /isTrustedTrackFrameSender/);
  assert.match(backgroundPageBridge + backgroundRuntime, /fetchFromTrackPage/);
  assert.match(backgroundRuntime, /fetch-source-media/);
  assert.match(backgroundDownloadHandlers, /page-media-result/);
  assert.match(backgroundDownloadHandlers, /validatedDownloadRequest/);
  assert.match(mediaRequest, /redirect: "error"/);
  assert.match(contentBridge, /event\.origin !== location\.origin/);
  assert.match(contentRuntimeMessages, /fetch-media-from-page/);
  assert.match(contentBridge, /fetch-media-result/);
  assert.match(sourceMedia, /fetchFromSourcePage/);
  assert.match(pageProbeNetworkCode, /credentials: "omit"/);
  assert.match(pageProbeNetworkCode, /referrer: getPageUrl\(\)/);
  assert.match(pageProbeNetworkCode, /referrerPolicy: "unsafe-url"/);
  assert.match(segmentDownload, /safeMediaUrl\(segment\.uri\)/);

  const downloadDisplay = await readFile(
    new URL("src/download-display.ts", root),
    "utf8",
  );

  assert.match(downloadDisplay, /function userError/);
  assert.notMatch(app, /setStatus\("Download failed", error\.message\)/);

  assert.match(segmentDownload, /isFatalSegmentHttpStatus\(response\.status\)/);

  assert.match(
    segmentDownloadPolicy,
    /const FATAL_SEGMENT_HTTP_STATUSES = new Set\(/,
  );

  assert.match(trackDownloadRules, /export function classifyTrackTopicFailure/);

  assert.match(
    trackTopicQueue,
    /shouldHaltTrackQueue[\s\S]*from "\.\.\/lib\/track\/track-queue-policy\.ts"/,
  );

  const queuePolicy = await readFile(
    new URL("src/lib/track/track-queue-policy.ts", root),
    "utf8",
  );

  assert.match(queuePolicy, /export function shouldHaltTrackQueue/);
  assert.match(trackTopicQueue, /async function runSingleTrackTopic/);
  assert.notMatch(popupDownload + popupRender, /if \(result\?\.error\)/);
  assert.match(popupDownload, /if \(!result\?\.ok\)/);
  assert.match(popupRender, /if \(!result\?\.ok\)/);
  assert.match(popup, /globalThis\.addEventListener\("error"/);
  assert.match(popup, /globalThis\.addEventListener\("unhandledrejection"/);
  assert.notMatch(trackPage, /if \(result\?\.error\)/);
  assert.match(trackPage, /if \(!result\?\.ok\)/);
  assert.match(trackPage, /globalThis\.addEventListener\("error"/);
  assert.match(trackPage, /globalThis\.addEventListener\("unhandledrejection"/);

  assert.match(
    pageProbeNetworkCode,
    /if\s*\(fetched\.rateLimited\)\s*\{?\s*return RATE_LIMITED_PROBE_RESULT;?\s*\}?/,
  );

  assert.match(
    pageProbeNetworkCode,
    /if\s*\(linked\.rateLimited\)\s*\{?\s*return RATE_LIMITED_PROBE_RESULT;?\s*\}?/,
  );

  assert.strictEqual(
    pageProbeNetworkCode.match(/rateLimited:\s*outcome\.rateLimited/g)?.length,
    3,
  );

  assert.match(pageProbeBatch, /rateLimited:\s*batchState\.rateLimited/);
  assert.match(pageSubtitleRecords, /media_transcript_id/);
  assert.match(pageTopicPayload, /extractTopicCompanionDocumentsFromRichText/);
  assert.match(trackPage, /DEFAULT_TRACK_DOWNLOAD_MODE/);
  assert.match(trackPage, /trackDownloadMode/);

  const diagramCapture = await readFile(
    new URL("src/background/excalidraw-capture.ts", root),
    "utf8",
  );

  const slidesCapture = await readFile(
    new URL("src/background/slides-capture.ts", root),
    "utf8",
  );

  assert.notMatch(
    `${exportFrameService}${diagramCapture}${slidesCapture}`,
    /openMinimizedWorkerTab|chrome\.windows\.create|captureVisibleTab/,
  );

  assert.match(backgroundFrameHandlers, /"diagram-frame-ready"/);
  assert.match(content, /"diagram-frame-ready"/);
  assert.match(backgroundFrameHandlers, /"slides-frame-ready"/);
  assert.match(content, /"slides-frame-ready"/);
  assert.match(topicDocumentDownload, /canonicalDocumentUrlKey/);

  assert.match(
    topicDocumentDownload,
    /annotateMarkdownWithDownloadedArtifacts/,
  );
});

test("should prevent else-branch and nested-ternary cognitive complexity regressions in core scripts", async () => {
  const coreFiles = [
    "src/background.ts",
    "src/content.ts",
    "src/track.ts",
    "src/page-track-probe.ts",
    "src/lib/subtitles/subtitle-language.ts",
    "src/lib/security/extension-messages.ts",
  ];

  for (const relative of coreFiles) {
    const text = await readFile(new URL(relative, root), "utf8");
    const lines = text.split(/\r?\n/);

    for (const [index, line] of lines.entries()) {
      if (/^\s*\/\//.test(line) || /^\s*\*/.test(line)) {
        continue;
      }

      assert.notMatch(
        line,
        /\belse\b/,
        `Unexpected else branch at ${relative}:${index + 1}`,
      );

      const stripped = line
        .replace(/\?\./g, "")
        .replace(/\?\?/g, "")
        .replace(/\/(?:\\.|[^/\\\n])+\/[gimsuy]*/g, "")
        .replace(/"(?:\\.|[^"\\\n])*"/g, "")
        .replace(/'(?:\\.|[^'\\\n])*'/g, "");

      assert.notMatch(
        stripped,
        /^\s*:\s+.*\?/,
        `Nested ternary continuation at ${relative}:${index + 1}`,
      );
    }
  }
});

test("should keep documentation files within line-length budgets", async () => {
  const files = await listTextFiles(
    rootPath,
    new Set([
      "node_modules",
      "vendor",
      "dist",
      "test-results",
      ".stryker-tmp",
      join(".agents", "skills"),
      join(".github", "skills"),
    ]),
  );

  const indexedDocumentation = new Set(
    collectIndexedDocumentation(rootPath).map((file) => join(rootPath, file)),
  );

  const markdownFiles = files.filter(
    (file) =>
      extname(file) === ".md" &&
      (!file.startsWith(join(rootPath, "docs")) ||
        indexedDocumentation.has(file)),
  );

  const readmePath = join(rootPath, "README.md");

  assert.ok(markdownFiles.includes(readmePath), "README.md must exist");

  for (const file of markdownFiles) {
    const text = await readFile(file, "utf8");
    const lineCount = text.trimEnd().split(/\r?\n/).length;
    const maxLines = file === readmePath ? 100 : 200;

    assert.ok(
      lineCount <= maxLines,
      `${file} has ${lineCount} lines (max ${maxLines})`,
    );
  }
});
