import { describe, expect, it } from "vitest";
import {
  checkTestPyramid,
  readTestPyramidCounts,
} from "../../../../scripts/test-pyramid.ts";

const browser = { stats: { expected: 8, unexpected: 0, flaky: 0, skipped: 0 } };

const suite = (category: string, count: number) => ({
  name: `C:\\project\\src\\tests\\${category}\\example.test.ts`,
  assertionResults: Array.from({ length: count }, () => ({ status: "passed" })),
});

describe("test pyramid verification", () => {
  it("counts passed cases by test category across operating systems", () => {
    const report = {
      success: true,
      testResults: [
        suite("unit", 70),
        suite("integration", 12),
        suite("contract", 8),
        suite("architecture", 2),
      ],
    };

    const counts = readTestPyramidCounts(report, browser);

    expect(counts).toEqual({
      unit: 70,
      integration: 12,
      contract: 8,
      architecture: 2,
      browser: 8,
    });

    expect(checkTestPyramid(counts)).toEqual([]);
  });

  it("reports missing categories and excessive browser tests", () => {
    const failures = checkTestPyramid({
      unit: 60,
      integration: 5,
      contract: 0,
      architecture: 0,
      browser: 35,
    });

    expect(failures).toEqual(
      expect.arrayContaining([
        expect.stringContaining("unit tests"),
        expect.stringContaining("integration tests"),
        expect.stringContaining("contract tests"),
        expect.stringContaining("Browser tests"),
        expect.stringContaining("architecture"),
      ]),
    );

    expect(
      checkTestPyramid({
        unit: 0,
        integration: 0,
        contract: 0,
        architecture: 0,
        browser: 0,
      }),
    ).toEqual(["No passing tests were reported."]);
  });

  it("rejects failed, skipped, flaky and unrecognized results", () => {
    expect(() => readTestPyramidCounts({ success: false }, browser)).toThrow(
      "successful Vitest",
    );

    const report = { success: true, testResults: [suite("unit", 1)] };

    expect(() =>
      readTestPyramidCounts(report, { stats: { ...browser.stats, flaky: 1 } }),
    ).toThrow("without failures");

    expect(() =>
      readTestPyramidCounts(report, {
        stats: { ...browser.stats, skipped: 1 },
      }),
    ).toThrow("without failures");

    expect(() =>
      readTestPyramidCounts(
        { ...report, testResults: [suite("unknown", 1)] },
        browser,
      ),
    ).toThrow("Unrecognized");

    expect(() =>
      readTestPyramidCounts(
        {
          ...report,
          testResults: [
            {
              ...suite("unit", 1),
              assertionResults: [{ status: "pending" }],
            },
          ],
        },
        browser,
      ),
    ).toThrow("without skips");
  });
});
