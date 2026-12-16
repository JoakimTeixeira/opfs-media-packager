import { describe, expect, it } from "vitest";
import {
  coveragePercentage,
  failedCoverageObjectives,
  meetsProductLineCoverage,
  meetsProductCoverage,
  productCoverageCount,
  summarizeSourceCoverage,
} from "../../../scripts/coverage-objectives.ts";

const root = process.cwd();
const count = (covered: number, total: number) => ({ covered, total });

const file = (lines: number, branches: number, functions: number) => ({
  lines: count(lines, 100),
  branches: count(branches, 100),
  functions: count(functions, 100),
});

describe("domain coverage objectives", () => {
  it("requires 80% combined line and condition coverage", () => {
    const summary = summarizeSourceCoverage(
      { "src/lib/example.ts": file(90, 70, 100) },
      root,
      "product",
    );

    expect(productCoverageCount(summary)).toEqual(count(160, 200));
    expect(meetsProductCoverage(summary)).toBe(true);

    expect(meetsProductCoverage({ ...summary, branches: count(69, 100) })).toBe(
      false,
    );
  });

  it("requires at least 80% of product lines without rounding up", () => {
    const summary = summarizeSourceCoverage(
      { "src/lib/example.ts": file(80, 100, 100) },
      root,
      "product",
    );

    expect(meetsProductLineCoverage(summary)).toBe(true);

    expect(
      meetsProductLineCoverage({ ...summary, lines: count(7999, 10000) }),
    ).toBe(false);
  });

  it("includes browser entry points in product coverage and excludes tooling", () => {
    const report = {
      "src/lib/example.ts": file(100, 100, 100),
      "src/background.ts": file(0, 0, 0),
      "src/tests/example.test.ts": file(100, 100, 100),
      "scripts/tool.ts": file(0, 0, 0),
    };

    const product = summarizeSourceCoverage(report, root, "product");
    const domain = summarizeSourceCoverage(report, root);

    expect(coveragePercentage(product.lines)).toBe(50);
    expect(coveragePercentage(domain.lines)).toBe(100);
  });

  it("aggregates only domain files and checks every objective", () => {
    const summary = summarizeSourceCoverage(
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
    const summary = summarizeSourceCoverage(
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
    expect(() => summarizeSourceCoverage(null, root)).toThrow("file metrics");
    expect(() => summarizeSourceCoverage({}, root)).toThrow("no src/lib");

    expect(() =>
      summarizeSourceCoverage({ "src/lib/example.ts": null }, root),
    ).toThrow("invalid file metrics");

    expect(() =>
      summarizeSourceCoverage(
        {
          "src/lib/example.ts": { ...file(100, 100, 100), lines: count(2, 1) },
        },
        root,
      ),
    ).toThrow("invalid metric counts");

    expect(() =>
      summarizeSourceCoverage(
        {
          "src/lib/example.ts": { ...file(100, 100, 100), lines: count(0, 0) },
        },
        root,
      ),
    ).toThrow("no src/lib lines");
  });
});
