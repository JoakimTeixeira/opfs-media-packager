import { repositoryPath as root } from "../support/repository.ts";
import { assert, test } from "vitest";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const ignoredDirectories = new Set([
  ".git",
  ".stryker-tmp",
  "coverage",
  "dist",
  "node_modules",
  "reports",
  "test-results",
  "vendor",
]);

async function findScssFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths: string[] = [];

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) {
        paths.push(...(await findScssFiles(join(directory, entry.name))));
      }

      continue;
    }

    if (entry.isFile() && extname(entry.name) === ".scss") {
      paths.push(join(directory, entry.name));
    }
  }

  return paths;
}

test("should keep every SCSS source file at or below 300 lines", async () => {
  const scssFiles = await findScssFiles(root);

  assert.ok(scssFiles.length > 0);

  for (const scssFile of scssFiles) {
    const source = await readFile(scssFile, "utf8");
    const lineCount = source.trimEnd().split(/\r?\n/).length;

    assert.ok(lineCount <= 300, `${scssFile} has ${lineCount} lines`);
  }
});
