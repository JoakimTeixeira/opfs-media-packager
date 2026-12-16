import path from "node:path";

const TEST_CATEGORIES = [
  "unit",
  "integration",
  "contract",
  "architecture",
  "browser",
] as const;

type TestCategory = (typeof TEST_CATEGORIES)[number];

export type TestPyramidCounts = Record<TestCategory, number>;

// Percentages describe executed test cases. Architecture checks are structural
// safeguards and require at least one passing case.
export const TEST_PYRAMID_LIMITS = {
  unitMinimum: 65,
  integrationMinimum: 8,
  contractMinimum: 4,
  browserMinimum: 2,
  browserMaximum: 15,
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function categoryForFile(file: string): Exclude<TestCategory, "browser"> {
  const normalized = file.replaceAll("\\", "/");

  const category =
    /(?:^|\/)src\/tests\/(unit|integration|contract|architecture)\//u.exec(
      normalized,
    )?.[1];

  if (!category || category === "browser") {
    throw new Error(`Unrecognized test category: ${file}`);
  }

  return category as Exclude<TestCategory, "browser">;
}

function browserTestCount(playwright: unknown): number {
  if (!isRecord(playwright) || !isRecord(playwright.stats)) {
    throw new Error("A Playwright results report is required.");
  }

  const stats = playwright.stats;

  for (const key of ["expected", "unexpected", "flaky", "skipped"]) {
    const count = stats[key];

    if (
      typeof count !== "number" ||
      !Number.isSafeInteger(count) ||
      count < 0
    ) {
      throw new Error("Playwright results contain invalid counts.");
    }
  }

  if (stats.unexpected !== 0 || stats.flaky !== 0 || stats.skipped !== 0) {
    throw new Error(
      "Browser tests must pass without failures, retries or skips.",
    );
  }

  return stats.expected as number;
}

function countVitestSuites(
  vitest: unknown,
): Omit<TestPyramidCounts, "browser"> {
  if (
    !isRecord(vitest) ||
    vitest.success !== true ||
    !Array.isArray(vitest.testResults)
  ) {
    throw new Error("A successful Vitest results report is required.");
  }

  const counts = {
    unit: 0,
    integration: 0,
    contract: 0,
    architecture: 0,
  };

  for (const suite of vitest.testResults) {
    if (
      !isRecord(suite) ||
      typeof suite.name !== "string" ||
      !Array.isArray(suite.assertionResults)
    ) {
      throw new Error("Vitest results contain an invalid test suite.");
    }

    const category = categoryForFile(suite.name);

    for (const test of suite.assertionResults) {
      if (!isRecord(test) || test.status !== "passed") {
        throw new Error(
          `Tests must pass without skips: ${path.basename(suite.name)}`,
        );
      }

      counts[category] += 1;
    }
  }

  return counts;
}

export function readTestPyramidCounts(
  vitest: unknown,
  playwright: unknown,
): TestPyramidCounts {
  return {
    ...countVitestSuites(vitest),
    browser: browserTestCount(playwright),
  };
}

export function checkTestPyramid(counts: TestPyramidCounts): readonly string[] {
  const total = TEST_CATEGORIES.reduce(
    (sum, category) => sum + counts[category],
    0,
  );

  if (!total) {
    return ["No passing tests were reported."];
  }

  const failures: string[] = [];

  const percentage = (category: TestCategory) =>
    (counts[category] * 100) / total;

  for (const [category, minimum] of [
    ["unit", TEST_PYRAMID_LIMITS.unitMinimum],
    ["integration", TEST_PYRAMID_LIMITS.integrationMinimum],
    ["contract", TEST_PYRAMID_LIMITS.contractMinimum],
    ["browser", TEST_PYRAMID_LIMITS.browserMinimum],
  ] as const) {
    if (percentage(category) < minimum) {
      failures.push(
        `${category} tests: ${percentage(category).toFixed(2)}% is below ${minimum}%.`,
      );
    }
  }

  if (percentage("browser") > TEST_PYRAMID_LIMITS.browserMaximum) {
    failures.push(
      `Browser tests: ${percentage("browser").toFixed(2)}% exceeds ${TEST_PYRAMID_LIMITS.browserMaximum}%.`,
    );
  }

  if (!counts.architecture) {
    failures.push("At least one architecture test must pass.");
  }

  return failures;
}
