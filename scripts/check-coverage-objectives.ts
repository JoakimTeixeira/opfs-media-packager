import { readFile } from "node:fs/promises";
import process from "node:process";
import {
  coveragePercentage,
  DOMAIN_COVERAGE_THRESHOLDS,
  failedCoverageObjectives,
  summarizeDomainCoverage,
} from "./coverage-objectives.ts";

const report: unknown = JSON.parse(
  await readFile("coverage/coverage-summary.json", "utf8"),
);

const summary = summarizeDomainCoverage(report, process.cwd());
const failures = failedCoverageObjectives(summary);

for (const metric of failures) {
  process.stderr.write(
    `[coverage] src/lib ${metric}: ${coveragePercentage(summary[metric])}% is below ${DOMAIN_COVERAGE_THRESHOLDS[metric]}%.\n`,
  );
}

if (!failures.length) {
  process.stdout.write(
    `[coverage] src/lib objectives passed. Lines ${coveragePercentage(summary.lines)}%, branches ${coveragePercentage(summary.branches)}%, functions ${coveragePercentage(summary.functions)}%.\n`,
  );
}

if (failures.length) {
  process.exitCode = 1;
}
