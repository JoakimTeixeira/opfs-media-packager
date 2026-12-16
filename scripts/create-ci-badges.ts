import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const COVERAGE_COLOR_THRESHOLDS = {
  brightgreen: 90,
  green: 80,
  yellow: 70,
  orange: 60,
} as const;

const [
  harnessPath,
  testPath,
  coveragePath,
  outputPath,
  sourceRootArgument,
  sonarBadgeArgument,
] = process.argv.slice(2);

const sourceRoot = sourceRootArgument || process.cwd();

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

type CiHarnessReport = {
  level?: { index?: unknown };
  score?: { earned?: unknown; max?: unknown };
};

type CiTestReport = {
  numTotalTests?: unknown;
  numPassedTests?: unknown;
  numFailedTests?: unknown;
};

type CiCoverageReport = {
  total?: {
    lines?: { pct?: unknown };
    branches?: { pct?: unknown };
  };
};

function requireNumericMetric(metric: unknown): number {
  if (typeof metric !== "number" || !Number.isFinite(metric)) {
    throw new TypeError("CI reports are missing a required numeric metric.");
  }

  return metric;
}

const harness = harnessReport as CiHarnessReport;
const tests = testReport as CiTestReport;
const coverage = coverageReport as CiCoverageReport;
const level = requireNumericMetric(harness.level?.index);
const earnedPoints = requireNumericMetric(harness.score?.earned);
const maximumPoints = requireNumericMetric(harness.score?.max);
const totalTests = requireNumericMetric(tests.numTotalTests);
const passedTests = requireNumericMetric(tests.numPassedTests);
const failedTests = requireNumericMetric(tests.numFailedTests);
const lineCoverage = requireNumericMetric(coverage.total?.lines?.pct);
const branchCoverage = requireNumericMetric(coverage.total?.branches?.pct);
const sonarBadgePath = sonarBadgeArgument || "sonar/quality-gate-badge.json";

const sonarBadge = JSON.parse(await readFile(sonarBadgePath, "utf8")) as {
  readonly status?: string;
};

if (sonarBadge.status !== "OK") {
  throw new Error("The committed local SonarQube quality gate must pass.");
}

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

function coverageBadgeColor(percentage: number): string {
  if (percentage >= COVERAGE_COLOR_THRESHOLDS.brightgreen) {
    return "brightgreen";
  }

  if (percentage >= COVERAGE_COLOR_THRESHOLDS.green) {
    return "green";
  }

  if (percentage >= COVERAGE_COLOR_THRESHOLDS.yellow) {
    return "yellow";
  }

  if (percentage >= COVERAGE_COLOR_THRESHOLDS.orange) {
    return "orange";
  }

  return "red";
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
  "coverage.json": badge(
    "test coverage",
    `${lineCoverage}%`,
    coverageBadgeColor(lineCoverage),
  ),
  "sonar-quality-gate.json": badge("quality gate", "passed", "brightgreen"),
  "node.json": badge("node", `v${process.versions.node}`, "brightgreen"),
  "typescript.json": badge(
    "typescript",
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
