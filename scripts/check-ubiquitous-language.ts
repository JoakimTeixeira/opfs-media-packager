import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { collectIndexedDocumentation } from "./project-documents.ts";

const COMPOUND_LEGACY_IDENTIFIER_PATTERN =
  /\b(?:[A-Z][a-zA-Z0-9]*(?:Lesson|Course|Playlist)[a-zA-Z0-9]*|(?:lesson|course|playlist)[A-Z][a-zA-Z0-9]*)\b/g;

const CAMEL_CASE_LEGACY_IDENTIFIER_PATTERN =
  /\b[a-z][a-zA-Z0-9]*(?:Lesson|Course|Playlist)[a-zA-Z0-9]*\b/g;

const ALLOWED_LEGACY_IDENTIFIERS = new Set(["lessonType"]);

const PROSE_LEGACY_TERM_PATTERN = /\b(?:playlists?|lessons?|courses?)\b/i;

const QUOTED_STRING_PATTERN = /(["'`])(?:\\.|(?!\1)[^\\])*\1/g;

const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  "dist",
  "coverage",
  "reports",
  "test-results",
  ".stryker-tmp",
  "vendor",
]);

function normalizePath(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

function scrubExternalBoundaries(line: string): string {
  return line
    .replace(/https?:\/\/[^\s)>`]+/g, "")
    .replace(/\/(?:internal_api\/)?courses\/[^\s)"'`>]*/gi, "")
    .replace(/\/lessons(?:\/[^\s)"'`>]*)?/gi, "")
    .replace(/\b(?:playlist|master)\.m3u8\b/gi, "");
}

function isDocOrHtmlTarget(normalizedPath: string): boolean {
  if (
    normalizedPath === "docs/CHANGELOG.md" ||
    normalizedPath === "docs/ubiquitous-language.md"
  ) {
    return false;
  }

  const isRootGuide = [
    "README.md",
    "AGENTS.md",
    "SECURITY.md",
    "CONTRIBUTING.md",
  ].includes(normalizedPath);

  const isDocumentationPage = /^docs\/.*\.md$/i.test(normalizedPath);
  const isExtensionPage = /^src\/[^/]+\.html$/i.test(normalizedPath);

  return isRootGuide || isDocumentationPage || isExtensionPage;
}

function isTypeScriptTarget(normalizedPath: string): boolean {
  return (
    /^(?:src|scripts)\/.*\.ts$/.test(normalizedPath) &&
    !normalizedPath.includes("__fixtures__/")
  );
}

function isProductionTypeScriptTarget(normalizedPath: string): boolean {
  return (
    normalizedPath.startsWith("src/") &&
    !normalizedPath.startsWith("src/tests/") &&
    normalizedPath.endsWith(".ts")
  );
}

function collectProseViolations(
  normalizedPath: string,
  lines: readonly string[],
): string[] {
  if (!isDocOrHtmlTarget(normalizedPath)) {
    return [];
  }

  return lines.flatMap((line, index) => {
    const scrubbed = scrubExternalBoundaries(line);

    if (!PROSE_LEGACY_TERM_PATTERN.test(scrubbed)) {
      return [];
    }

    return [
      `${normalizedPath}:${index + 1} uses legacy domain wording: ${line.trim()}`,
    ];
  });
}

function collectIdentifierViolations(
  normalizedPath: string,
  lines: readonly string[],
): string[] {
  const isProduction = isProductionTypeScriptTarget(normalizedPath);

  return lines.flatMap((line, index) => {
    const pascalMatches = [
      ...line.matchAll(COMPOUND_LEGACY_IDENTIFIER_PATTERN),
    ];

    const camelMatches = isProduction
      ? [...line.matchAll(CAMEL_CASE_LEGACY_IDENTIFIER_PATTERN)]
      : [];

    const matches = [...pascalMatches, ...camelMatches].map(
      (match) => match[0],
    );

    const legacyNames = [...new Set(matches)].filter(
      (identifier) => !ALLOWED_LEGACY_IDENTIFIERS.has(identifier),
    );

    if (!legacyNames.length) {
      return [];
    }

    return [
      `${normalizedPath}:${index + 1} uses legacy domain identifier(s): ${legacyNames.join(", ")}`,
    ];
  });
}

function collectProductionStringViolations(
  normalizedPath: string,
  lines: readonly string[],
): string[] {
  if (!isProductionTypeScriptTarget(normalizedPath)) {
    return [];
  }

  return lines.flatMap((line, index) => {
    const scrubbed = line.replace(/\bplaylist\.m3u8\b/gi, "");

    const badLiterals = [...scrubbed.matchAll(QUOTED_STRING_PATTERN)]
      .map((match) => match[0])
      .filter((literal) => /\bplaylist\b/i.test(literal));

    if (!badLiterals.length) {
      return [];
    }

    return [
      `${normalizedPath}:${index + 1} uses "playlist" in literal: ${badLiterals.join(", ")}`,
    ];
  });
}

/**
 * Inspects one project file for ubiquitous-language violations while
 * preserving documented external-protocol boundaries.
 */
export function findUbiquitousLanguageViolations(
  filePath: string,
  content: string,
): string[] {
  const normalizedPath = normalizePath(filePath);
  const lines = content.split(/\r?\n/);

  if (isDocOrHtmlTarget(normalizedPath)) {
    return collectProseViolations(normalizedPath, lines);
  }

  if (!isTypeScriptTarget(normalizedPath)) {
    return [];
  }

  return [
    ...collectIdentifierViolations(normalizedPath, lines),
    ...collectProductionStringViolations(normalizedPath, lines),
  ];
}

function walkProjectFiles(
  rootDir: string,
  targetPath: string,
  collected: string[],
): void {
  const absoluteTarget = join(rootDir, targetPath);

  if (!existsSync(absoluteTarget)) {
    return;
  }

  for (const entry of readdirSync(absoluteTarget, { withFileTypes: true })) {
    if (SKIPPED_DIRECTORIES.has(entry.name)) {
      continue;
    }

    const fullPath = join(absoluteTarget, entry.name);

    if (entry.isDirectory()) {
      walkProjectFiles(rootDir, relative(rootDir, fullPath), collected);
      continue;
    }

    if ([".ts", ".html", ".md"].includes(extname(entry.name))) {
      collected.push(normalizePath(relative(rootDir, fullPath)));
    }
  }
}

function collectHarnessPresenceViolations(rootDir: string): string[] {
  const violations: string[] = [];
  const glossaryPath = join(rootDir, "docs", "ubiquitous-language.md");
  const agentsPath = join(rootDir, "AGENTS.md");

  if (!existsSync(glossaryPath)) {
    violations.push("Missing docs/ubiquitous-language.md glossary.");
  }

  if (
    !existsSync(agentsPath) ||
    !readFileSync(agentsPath, "utf8").includes("docs/ubiquitous-language.md")
  ) {
    violations.push("AGENTS.md must link to docs/ubiquitous-language.md.");
  }

  return violations;
}

/**
 * Validates ubiquitous-language conformance across documentation, UI HTML,
 * source code, and tests from a repository root directory.
 */
export function checkRepositoryUbiquitousLanguage(rootDir: string): string[] {
  const violations = collectHarnessPresenceViolations(rootDir);

  const targetFiles = [
    "README.md",
    "AGENTS.md",
    "SECURITY.md",
    "CONTRIBUTING.md",
  ];

  targetFiles.push(...collectIndexedDocumentation(rootDir));

  for (const directory of ["src", "scripts"]) {
    walkProjectFiles(rootDir, directory, targetFiles);
  }

  for (const relativeFile of targetFiles) {
    const fullPath = join(rootDir, relativeFile);

    if (!existsSync(fullPath)) {
      continue;
    }

    violations.push(
      ...findUbiquitousLanguageViolations(
        relativeFile,
        readFileSync(fullPath, "utf8"),
      ),
    );
  }

  return violations;
}

function runCli(): void {
  const violations = checkRepositoryUbiquitousLanguage(process.cwd());

  if (violations.length > 0) {
    process.stderr.write(
      `Ubiquitous language violations (${violations.length}):\n${violations.join("\n")}\n`,
    );

    process.exit(1);
  }

  process.stdout.write("Ubiquitous language check passed.\n");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runCli();
}
