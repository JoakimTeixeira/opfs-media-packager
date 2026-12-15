import type { ExternalValue } from "../src/lib/security/external-values.ts";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const [harnessPath, testPath, coveragePath, outputPath, sourceRootArg] =
  process.argv.slice(2);

const sourceRoot = sourceRootArg || process.cwd();

if (![harnessPath, testPath, coveragePath, outputPath].every(Boolean)) {
  throw new Error(
    "Usage: node scripts/create-ci-badges.ts <harness.json> <tests.json> <coverage-summary.json> <output-dir>",
  );
}

const [harnessReport, testReport, coverageReport] = await Promise.all(
  [harnessPath, testPath, coveragePath].map(async (reportPath) =>
    JSON.parse(await readFile(reportPath, "utf8")),
  ),
);

type HarnessReport = {
  level?: { index?: ExternalValue };
  score?: { earned?: ExternalValue; max?: ExternalValue };
};

type TestReport = {
  numTotalTests?: ExternalValue;
  numPassedTests?: ExternalValue;
  numFailedTests?: ExternalValue;
};

type CoverageReport = {
  total?: {
    lines?: { pct?: ExternalValue };
    branches?: { pct?: ExternalValue };
  };
};

function numericMetric(metric: ExternalValue): number {
  if (typeof metric !== "number" || !Number.isFinite(metric)) {
    throw new Error("CI reports are missing a required numeric metric.");
  }

  return metric;
}

const harness = harnessReport as HarnessReport;
const tests = testReport as TestReport;
const coverage = coverageReport as CoverageReport;
const level = numericMetric(harness.level?.index);
const earnedPoints = numericMetric(harness.score?.earned);
const maximumPoints = numericMetric(harness.score?.max);
const totalTests = numericMetric(tests.numTotalTests);
const passedTests = numericMetric(tests.numPassedTests);
const failedTests = numericMetric(tests.numFailedTests);
const lineCoverage = numericMetric(coverage.total?.lines?.pct);
const branchCoverage = numericMetric(coverage.total?.branches?.pct);

if (
  [
    level,
    earnedPoints,
    maximumPoints,
    totalTests,
    passedTests,
    failedTests,
  ].some((metric) => !Number.isInteger(metric) || metric < 0) ||
  earnedPoints > maximumPoints ||
  passedTests + failedTests > totalTests ||
  [lineCoverage, branchCoverage].some((metric) => metric < 0 || metric > 100)
) {
  throw new Error("CI reports contain invalid metric values.");
}

const levelNames = [
  "Unharnessed",
  "Documented",
  "Guided",
  "Sensing",
  "Self-correcting",
];

const levelColors = ["red", "orange", "yellow", "yellowgreen", "brightgreen"];
const levelName = levelNames[level];
const levelColor = levelColors[level];

if (!levelName || !levelColor || maximumPoints <= 0 || totalTests <= 0) {
  throw new Error(
    "CI reports contain an unsupported score level or empty totals.",
  );
}

const badge = (label: string, message: string, color: string) => ({
  schemaVersion: 1,
  label,
  message,
  color,
});

const IGNORED_SOURCE_DIRECTORIES = new Set([
  "node_modules",
  "vendor",
  "dist",
  "coverage",
  "reports",
  "test-results",
  ".git",
  ".stryker-tmp",
  ".agents",
  ".github",
]);

const TYPESCRIPT_EXTENSIONS = new Set([".ts", ".mts", ".cts"]);
const JAVASCRIPT_EXTENSIONS = new Set([".js", ".mjs", ".cjs"]);

async function collectLanguageByteTotals(
  directory: string,
): Promise<{ readonly tsBytes: number; readonly jsBytes: number }> {
  const entries = await readdir(directory, { withFileTypes: true });
  const totals = { tsBytes: 0, jsBytes: 0 };

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_SOURCE_DIRECTORIES.has(entry.name)) {
        continue;
      }

      const nested = await collectLanguageByteTotals(
        path.join(directory, entry.name),
      );

      totals.tsBytes += nested.tsBytes;
      totals.jsBytes += nested.jsBytes;
      continue;
    }

    const extension = path.extname(entry.name).toLowerCase();

    if (
      !TYPESCRIPT_EXTENSIONS.has(extension) &&
      !JAVASCRIPT_EXTENSIONS.has(extension)
    ) {
      continue;
    }

    const fileStats = await stat(path.join(directory, entry.name));

    if (TYPESCRIPT_EXTENSIONS.has(extension)) {
      totals.tsBytes += fileStats.size;
      continue;
    }

    totals.jsBytes += fileStats.size;
  }

  return totals;
}

async function measureTypeScriptPercentage(rootDir: string): Promise<number> {
  const { tsBytes, jsBytes } = await collectLanguageByteTotals(rootDir);
  const totalBytes = tsBytes + jsBytes;

  return totalBytes > 0 ? Math.round((tsBytes / totalBytes) * 1000) / 10 : 0;
}

function formatPercentage(percentage: number): string {
  return Number.isInteger(percentage)
    ? `${percentage}%`
    : `${percentage.toFixed(1)}%`;
}

const typeScriptPercentage = await measureTypeScriptPercentage(sourceRoot);

const badges = {
  "harness.json": badge(
    "harness",
    `L${level} ${earnedPoints}/${maximumPoints}`,
    levelColor,
  ),
  "tests.json": badge(
    "tests",
    `${passedTests}/${totalTests} passing`,
    failedTests === 0 && passedTests === totalTests ? "brightgreen" : "red",
  ),
  "line-coverage.json": badge(
    "line coverage",
    `${lineCoverage}%`,
    lineCoverage >= 100 ? "brightgreen" : "red",
  ),
  "branch-coverage.json": badge(
    "branch coverage",
    `${branchCoverage}%`,
    branchCoverage >= 96 ? "brightgreen" : "red",
  ),
  "node.json": badge("node", `v${process.versions.node}`, "brightgreen"),
  "typescript.json": badge(
    "TypeScript",
    formatPercentage(typeScriptPercentage),
    "3178c6",
  ),
};

await mkdir(outputPath, { recursive: true });

await Promise.all(
  Object.entries(badges).map(([fileName, data]) =>
    writeFile(path.join(outputPath, fileName), `${JSON.stringify(data)}\n`),
  ),
);
