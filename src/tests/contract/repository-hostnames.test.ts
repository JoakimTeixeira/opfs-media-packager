import { repositoryPath as rootPath } from "../support/repository.ts";
import { assert, test } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { collectIndexedDocumentation } from "../../../scripts/project-documents.ts";

const allowedPublicIntegrationHosts = new Set([
  "developer.chrome.com",
  "www.pearson.com",
  "leanpub.com",
  "www.manning.com",
  "martinfowler.com",
  "testing.googleblog.com",
  "playwright.dev",
  "stryker-mutator.io",
  "nodejs.org",
  "www.w3.org",
  "unpkg.com",
  "github.com",
  "gist.github.com",
  "img.shields.io",
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "www.youtube-nocookie.com",
  "youtu.be",
  "vimeo.com",
  "www.vimeo.com",
  "player.vimeo.com",
  "player.mediadelivery.net",
  "b-cdn.net",
  "iframely.net",
  "www.iframely.net",
  "excalidraw.com",
  "app.excalidraw.com",
  "link.excalidraw.com",
  "export.excalidraw.com",
  "json.excalidraw.com",
  "firebasestorage.googleapis.com",
  "e2e.excalidraw.com",
  "notexcalidraw.com",
  "json.schemastore.org",
  "developer.mozilla.org",
  "www.cloudflare.com",
  "www.investopedia.com",
  "www.statology.org",
  "varianceexplained.org",
  "www.typescriptlang.org",
  "docs.sonarsource.com",
]);

const allowedSyntheticHostnames = new Set([
  "localhost",
  "example",
  "example.com",
  "example.test",
  "host.local",
  "x",
]);

const allowedSyntheticHostSuffixes = [
  ".example",
  ".example.com",
  ".example.net",
  ".example.org",
  ".example.test",
  ".example.com.br",
  ".test",
  ".local",
];

async function listRepositoryTextFiles(directory: string): Promise<string[]> {
  const pathFromRoot = relative(rootPath, directory).replaceAll("\\", "/");

  if (
    [
      ".agents/skills",
      ".github/skills",
      ".scannerwork",
      ".stryker-tmp",
      "test-results",
    ].some(
      (directoryName) =>
        pathFromRoot === directoryName ||
        pathFromRoot.startsWith(`${directoryName}/`),
    )
  ) {
    return [];
  }

  const entries = await readdir(directory, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    if (
      ["node_modules", "vendor", "dist", "coverage", "reports"].includes(
        entry.name,
      )
    ) {
      continue;
    }

    const fullPath = join(directory, entry.name);

    if (entry.isDirectory()) {
      results.push(...(await listRepositoryTextFiles(fullPath)));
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
      results.push(fullPath);
    }
  }

  return results;
}

function isAllowedRepositoryHostname(hostname: string): boolean {
  if (
    allowedPublicIntegrationHosts.has(hostname) ||
    allowedSyntheticHostnames.has(hostname)
  ) {
    return true;
  }

  if (
    allowedSyntheticHostSuffixes.some((suffix) => hostname.endsWith(suffix))
  ) {
    return true;
  }

  return /^(?:127\.0\.0\.1|10\.\d+\.\d+\.\d+|172\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)$/.test(
    hostname,
  );
}

test("should use only anonymized example domains and documented public integrations", async () => {
  const files = await listRepositoryTextFiles(rootPath);

  const indexedDocumentation = new Set(
    collectIndexedDocumentation(rootPath).map((file) => join(rootPath, file)),
  );

  for (const file of files) {
    if (
      file.startsWith(join(rootPath, "docs")) &&
      !indexedDocumentation.has(file)
    ) {
      continue;
    }

    if (file.endsWith("package-lock.json")) {
      continue;
    }

    const text = await readFile(file, "utf8");

    for (const match of text.matchAll(
      /https?:\/\/(?:[^\s"'`<>/@${}]+@)?([^/\s"'`),;<>\\${}:[\]?#]+)/g,
    )) {
      const hostname = (match[1] ?? "")
        .replace(/\*\.?/g, "")
        .replace(/\.+$/, "")
        .toLowerCase();

      if (!hostname) {
        continue;
      }

      assert.ok(
        isAllowedRepositoryHostname(hostname),
        `Unexpected non-anonymized hostname "${hostname}" in ${relative(rootPath, file)}`,
      );
    }
  }
});
