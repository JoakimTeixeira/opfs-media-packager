import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const markdownLinkPattern = /\]\(([^)#]+\.md)(?:#[^)]*)?\)/gi;

/** Returns the Markdown guides reachable from the documentation index. */
export function collectIndexedDocumentation(rootDirectory: string): string[] {
  const documentationDirectory = resolve(rootDirectory, "docs");
  const pendingPaths = [join(documentationDirectory, "README.md")];
  const collectedPaths = new Set<string>();

  while (pendingPaths.length) {
    const documentPath = pendingPaths.pop();

    if (!documentPath || collectedPaths.has(documentPath)) {
      continue;
    }

    const pathFromDocumentation = relative(
      documentationDirectory,
      documentPath,
    );

    if (
      isAbsolute(pathFromDocumentation) ||
      pathFromDocumentation.startsWith(`..${sep}`)
    ) {
      continue;
    }

    if (!existsSync(documentPath)) {
      continue;
    }

    collectedPaths.add(documentPath);
    const contents = readFileSync(documentPath, "utf8");

    for (const match of contents.matchAll(markdownLinkPattern)) {
      const target = match[1];

      if (!target) {
        continue;
      }

      pendingPaths.push(resolve(dirname(documentPath), target));
    }
  }

  return [...collectedPaths]
    .sort((firstPath, secondPath) => firstPath.localeCompare(secondPath))
    .map((documentPath) =>
      relative(rootDirectory, documentPath).replaceAll("\\", "/"),
    );
}
