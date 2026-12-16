import { readFile } from "node:fs/promises";
import process from "node:process";
import {
  failedProductAreas,
  productAreaCoverage,
} from "./product-area-coverage.ts";
import {
  coveragePercentage,
  DOMAIN_COVERAGE_THRESHOLDS,
  failedCoverageObjectives,
  meetsProductLineCoverage,
  meetsProductCoverage,
  productCoverageCount,
  PRODUCT_COVERAGE_THRESHOLD,
  PRODUCT_LINE_COVERAGE_THRESHOLD,
  summarizeSourceCoverage,
} from "./coverage-objectives.ts";

const report: unknown = JSON.parse(
  await readFile("coverage/coverage-summary.json", "utf8"),
);

const summary = summarizeSourceCoverage(report, process.cwd());
const failures = failedCoverageObjectives(summary);

const productSummary = summarizeSourceCoverage(
  report,
  process.cwd(),
  "product",
);

const productPassed = meetsProductLineCoverage(productSummary);
const combinedPassed = meetsProductCoverage(productSummary);
const areas = productAreaCoverage(report, process.cwd());
const areaFailures = failedProductAreas(areas);

if (!productPassed) {
  process.stderr.write(
    `[coverage] Product lines: ${coveragePercentage(productSummary.lines)}% is below ${PRODUCT_LINE_COVERAGE_THRESHOLD}%.\n`,
  );
}

if (!combinedPassed) {
  process.stderr.write(
    `[coverage] Product lines and conditions: ${coveragePercentage(productCoverageCount(productSummary))}% is below ${PRODUCT_COVERAGE_THRESHOLD}%.\n`,
  );
}

for (const metric of failures) {
  process.stderr.write(
    `[coverage] src/lib ${metric}: ${coveragePercentage(summary[metric])}% is below ${DOMAIN_COVERAGE_THRESHOLDS[metric]}%.\n`,
  );
}

for (const failure of areaFailures) {
  process.stderr.write(`[coverage] ${failure}\n`);
}

if (
  !failures.length &&
  productPassed &&
  combinedPassed &&
  !areaFailures.length
) {
  process.stdout.write(
    `[coverage] src/lib objectives passed. Lines ${coveragePercentage(summary.lines)}%, branches ${coveragePercentage(summary.branches)}%, functions ${coveragePercentage(summary.functions)}%.\n`,
  );
}

if (
  failures.length ||
  !productPassed ||
  !combinedPassed ||
  areaFailures.length
) {
  process.exitCode = 1;
}
