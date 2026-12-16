import path from "node:path";

export const DOMAIN_COVERAGE_PATTERN = "src/lib/**/*.ts";
export const PRODUCT_LINE_COVERAGE_THRESHOLD = 80;
export const PRODUCT_COVERAGE_THRESHOLD = 80;
export const DOMAIN_COVERAGE_THRESHOLDS = {
  lines: 100,
  branches: 96,
  functions: 97,
} as const;

const COVERAGE_METRICS = ["lines", "branches", "functions"] as const;
const PERCENTAGE_HUNDREDTHS = 10_000;

type CoverageMetric = (typeof COVERAGE_METRICS)[number];

type CoverageCount = { readonly total: number; readonly covered: number };

type CoverageSummary = Readonly<Record<CoverageMetric, CoverageCount>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isNonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function readCount(value: unknown): CoverageCount {
  if (!isRecord(value)) {
    throw new Error("Coverage report contains invalid metric counts.");
  }

  const { total, covered } = value;

  if (
    !isNonnegativeInteger(total) ||
    !isNonnegativeInteger(covered) ||
    total < covered
  ) {
    throw new Error("Coverage report contains invalid metric counts.");
  }

  return { total, covered };
}

export function summarizeSourceCoverage(
  report: unknown,
  root: string,
  scope: "domain" | "product" = "domain",
): CoverageSummary {
  if (!isRecord(report)) {
    throw new Error("Coverage report must contain file metrics.");
  }

  const files = Object.entries(report).filter(([file]) => {
    const relative = path
      .relative(path.resolve(root), path.resolve(root, file))
      .split(path.sep)
      .join("/");

    if (scope === "product") {
      return /^src\/(?!tests\/).+\.ts$/u.test(relative);
    }

    return /^src\/lib\/.+\.ts$/u.test(relative);
  });

  if (!files.length) {
    throw new Error("Coverage report contains no src/lib TypeScript files.");
  }

  const totals = {
    lines: { total: 0, covered: 0 },
    branches: { total: 0, covered: 0 },
    functions: { total: 0, covered: 0 },
  };

  for (const [, file] of files) {
    if (!isRecord(file)) {
      throw new Error("Coverage report contains invalid file metrics.");
    }

    for (const metric of COVERAGE_METRICS) {
      const count = readCount(file[metric]);

      totals[metric].total += count.total;
      totals[metric].covered += count.covered;
    }
  }

  if (totals.lines.total === 0) {
    throw new Error("Coverage report contains no src/lib lines.");
  }

  return totals;
}

export function coveragePercentage(count: CoverageCount): number {
  return count.total === 0
    ? 100
    : Math.floor((count.covered * PERCENTAGE_HUNDREDTHS) / count.total) / 100;
}

export function failedCoverageObjectives(
  summary: CoverageSummary,
): readonly CoverageMetric[] {
  return COVERAGE_METRICS.filter((metric) => {
    const { covered, total } = summary[metric];

    return covered * 100 < DOMAIN_COVERAGE_THRESHOLDS[metric] * total;
  });
}

export function meetsProductLineCoverage(summary: CoverageSummary): boolean {
  return (
    summary.lines.covered * 100 >=
    PRODUCT_LINE_COVERAGE_THRESHOLD * summary.lines.total
  );
}

export function productCoverageCount(summary: CoverageSummary): CoverageCount {
  return {
    covered: summary.lines.covered + summary.branches.covered,
    total: summary.lines.total + summary.branches.total,
  };
}

export function meetsProductCoverage(summary: CoverageSummary): boolean {
  const { covered, total } = productCoverageCount(summary);

  return total > 0 && covered * 100 >= PRODUCT_COVERAGE_THRESHOLD * total;
}
