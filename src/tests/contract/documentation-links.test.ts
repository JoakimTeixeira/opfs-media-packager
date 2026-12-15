import { repositoryPath as projectRoot } from "../support/repository.ts";
import { expect, test } from "vitest";
import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { collectIndexedDocumentation } from "../../../scripts/project-documents.ts";

function markdownHeadingAnchors(contents: string): Set<string> {
  const anchors = new Set<string>();
  const occurrences = new Map<string, number>();

  for (const match of contents.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const heading = match[1];

    if (!heading) {
      continue;
    }

    const baseAnchor = markdownHeadingAnchor(heading);
    const occurrence = occurrences.get(baseAnchor) ?? 0;

    occurrences.set(baseAnchor, occurrence + 1);
    anchors.add(occurrence === 0 ? baseAnchor : `${baseAnchor}-${occurrence}`);
  }

  return anchors;
}

function markdownLinks(contents: string): string[] {
  const prose = contents.replace(/^```[\s\S]*?^```\s*$/gm, "");

  return [...prose.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1] ?? "");
}

function markdownHeadingAnchor(heading: string): string {
  return heading
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_\-\s]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
}

async function assertLocalDocumentationLink(
  documentPath: string,
  contents: string,
  link: string,
): Promise<void> {
  const [target = "", rawFragment] = link.split("#", 2);

  if (/^(?:https?:|mailto:)/i.test(target)) {
    return;
  }

  if (!target && !rawFragment) {
    return;
  }

  const linkedPath = target
    ? resolve(dirname(documentPath), decodeURIComponent(target))
    : documentPath;

  await expect(
    access(linkedPath),
    `${documentPath} links to a missing path: ${target || documentPath}`,
  ).resolves.toBeUndefined();

  if (!rawFragment) {
    return;
  }

  const linkedContents =
    linkedPath === documentPath ? contents : await readFile(linkedPath, "utf8");

  const anchors = markdownHeadingAnchors(linkedContents);
  const fragment = decodeURIComponent(rawFragment);

  expect(
    anchors,
    `${documentPath} links to a missing section in ${target || "this file"}: #${fragment}`,
  ).toContain(fragment);
}

test("should map Markdown headings to usable section fragments", () => {
  const contents = [
    "## Keep `Track` progress!",
    "## Keep `Track` progress!",
  ].join("\n");

  expect(markdownHeadingAnchors(contents)).toEqual(
    new Set(["keep-track-progress", "keep-track-progress-1"]),
  );
});

test("should resolve local documentation links and their section headings", async () => {
  const documentPaths = collectIndexedDocumentation(projectRoot).map((path) =>
    join(projectRoot, path),
  );

  const documents = [
    join(projectRoot, "README.md"),
    join(projectRoot, "SECURITY.md"),
    join(projectRoot, "CONTRIBUTING.md"),
    ...documentPaths,
  ];

  for (const documentPath of documents) {
    const contents = await readFile(documentPath, "utf8");

    for (const link of markdownLinks(contents)) {
      await assertLocalDocumentationLink(documentPath, contents, link);
    }
  }
});
