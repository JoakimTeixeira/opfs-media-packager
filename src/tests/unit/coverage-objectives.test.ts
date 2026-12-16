import { describe, expect, it } from "vitest";
import {
  coveragePercentage,
  failedCoverageObjectives,
  summarizeDomainCoverage,
} from "../../../scripts/coverage-objectives.ts";

const root = process.cwd();
const count = (covered: number, total: number) => ({ covered, total });

const file = (lines: number, branches: number, functions: number) => ({
  lines: count(lines, 100),
  branches: count(branches, 100),
  functions: count(functions, 100),
});

describe("domain coverage objectives", () => {
  it("aggregates only domain files and checks every objective", () => {
    const summary = summarizeDomainCoverage(
      {
        "src/lib/first.ts": file(100, 96, 97),
        "src/lib/nested/second.ts": file(100, 98, 99),
        "scripts/tool.ts": file(0, 0, 0),
        total: file(0, 0, 0),
      },
      root,
    );

    expect(coveragePercentage(summary.lines)).toBe(100);
    expect(coveragePercentage(summary.branches)).toBe(97);
    expect(coveragePercentage(summary.functions)).toBe(98);
    expect(failedCoverageObjectives(summary)).toEqual([]);
  });

  it("reports each objective below its threshold without rounding up", () => {
    const summary = summarizeDomainCoverage(
      { "src/lib/example.ts": file(99, 95, 96) },
      root,
    );

    expect(failedCoverageObjectives(summary)).toEqual([
      "lines",
      "branches",
      "functions",
    ]);

    expect(coveragePercentage(count(2, 3))).toBe(66.66);
    expect(coveragePercentage(count(0, 0))).toBe(100);
  });

  it("rejects missing, empty, and invalid domain metrics", () => {
    expect(() => summarizeDomainCoverage(null, root)).toThrow("file metrics");
    expect(() => summarizeDomainCoverage({}, root)).toThrow("no src/lib");

    expect(() =>
      summarizeDomainCoverage({ "src/lib/example.ts": null }, root),
    ).toThrow("invalid file metrics");

    expect(() =>
      summarizeDomainCoverage(
        {
          "src/lib/example.ts": { ...file(100, 100, 100), lines: count(2, 1) },
        },
        root,
      ),
    ).toThrow("invalid metric counts");

    expect(() =>
      summarizeDomainCoverage(
        {
          "src/lib/example.ts": { ...file(100, 100, 100), lines: count(0, 0) },
        },
        root,
      ),
    ).toThrow("no src/lib lines");
  });
});
