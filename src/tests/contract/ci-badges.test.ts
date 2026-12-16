import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const generatorPath = path.resolve("scripts/create-ci-badges.ts");

function runBadgeGenerator(
  reports: {
    harness: Record<string, unknown>;
    tests: Record<string, unknown>;
    coverage: Record<string, unknown>;
  },
  sourceRoot?: string,
) {
  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), "ci-badges-"));

  const reportPaths = ["harness.json", "tests.json", "coverage.json"].map(
    (fileName) => path.join(temporaryDirectory, fileName),
  );

  const outputDirectory = path.join(temporaryDirectory, "badges");

  [reports.harness, reports.tests, reports.coverage].forEach(
    (report, index) => {
      writeFileSync(reportPaths[index], JSON.stringify(report));
    },
  );

  const args = [
    generatorPath,
    ...reportPaths,
    outputDirectory,
    ...(sourceRoot ? [sourceRoot] : []),
  ];

  const result = spawnSync(process.execPath, args, { encoding: "utf8" });

  if (result.status !== 0) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
    throw new Error(result.stderr);
  }

  const readBadge = (fileName: string) =>
    JSON.parse(
      readFileSync(path.join(outputDirectory, fileName), "utf8"),
    ) as Record<string, unknown>;

  return { temporaryDirectory, readBadge };
}

describe("CI badge data", () => {
  it("should publish measured harness, test, and coverage results", () => {
    const result = runBadgeGenerator({
      harness: {
        level: { index: 4 },
        score: { earned: 105, max: 105 },
      },
      tests: {
        numTotalTests: 238,
        numPassedTests: 238,
        numFailedTests: 0,
      },
      coverage: {
        total: {
          lines: { pct: 100 },
          branches: { pct: 97.38 },
        },
      },
    });

    try {
      expect(result.readBadge("harness.json")).toMatchObject({
        label: "harness",
        message: "L4 105/105",
        color: "brightgreen",
      });

      expect(result.readBadge("tests.json")).toMatchObject({
        label: "tests",
        message: "238/238 passing",
        color: "brightgreen",
      });

      expect(result.readBadge("coverage.json")).toMatchObject({
        label: "test coverage",
        message: "100%",
        color: "brightgreen",
      });

      expect(result.readBadge("sonar-quality-gate.json")).toMatchObject({
        label: "quality gate",
        message: "passed",
        color: "brightgreen",
      });

      expect(result.readBadge("node.json")).toMatchObject({
        label: "node",
        message: `v${process.versions.node}`,
        color: "brightgreen",
      });

      expect(result.readBadge("typescript.json")).toMatchObject({
        label: "typescript",
        color: "3178c6",
      });
    } finally {
      rmSync(result.temporaryDirectory, { recursive: true, force: true });
    }
  });

  it("should measure TypeScript percentage while ignoring build and vendor directories", () => {
    const sampleRoot = mkdtempSync(path.join(tmpdir(), "ci-ts-pct-"));

    try {
      writeFileSync(path.join(sampleRoot, "main.ts"), "a".repeat(75));
      writeFileSync(path.join(sampleRoot, "config.js"), "b".repeat(25));
      mkdirSync(path.join(sampleRoot, "dist"), { recursive: true });

      writeFileSync(
        path.join(sampleRoot, "dist", "bundle.js"),
        "c".repeat(400),
      );

      mkdirSync(path.join(sampleRoot, "node_modules"), { recursive: true });

      writeFileSync(
        path.join(sampleRoot, "node_modules", "dep.js"),
        "d".repeat(400),
      );

      const result = runBadgeGenerator(
        {
          harness: { level: { index: 4 }, score: { earned: 105, max: 105 } },
          tests: { numTotalTests: 5, numPassedTests: 5, numFailedTests: 0 },
          coverage: { total: { lines: { pct: 100 }, branches: { pct: 98 } } },
        },
        sampleRoot,
      );

      try {
        expect(result.readBadge("typescript.json")).toMatchObject({
          label: "typescript",
          message: "75%",
          color: "3178c6",
        });
      } finally {
        rmSync(result.temporaryDirectory, { recursive: true, force: true });
      }
    } finally {
      rmSync(sampleRoot, { recursive: true, force: true });
    }
  });

  it("should mark test failures red", () => {
    const result = runBadgeGenerator({
      harness: {
        level: { index: 4 },
        score: { earned: 105, max: 105 },
      },
      tests: {
        numTotalTests: 238,
        numPassedTests: 237,
        numFailedTests: 1,
      },
      coverage: {
        total: {
          lines: { pct: 100 },
          branches: { pct: 97.38 },
        },
      },
    });

    try {
      expect(result.readBadge("tests.json")).toMatchObject({
        message: "237/238 passing",
        color: "red",
      });
    } finally {
      rmSync(result.temporaryDirectory, { recursive: true, force: true });
    }
  });

  it("should show total line coverage and its badge color", () => {
    const result = runBadgeGenerator({
      harness: { level: { index: 3 }, score: { earned: 90, max: 105 } },
      tests: { numTotalTests: 5, numPassedTests: 5, numFailedTests: 0 },
      coverage: { total: { lines: { pct: 99 }, branches: { pct: 95 } } },
    });

    try {
      expect(result.readBadge("harness.json")).toMatchObject({
        message: "L3 90/105",
        color: "yellowgreen",
      });

      expect(result.readBadge("coverage.json")).toMatchObject({
        label: "test coverage",
        message: "99%",
        color: "brightgreen",
      });
    } finally {
      rmSync(result.temporaryDirectory, { recursive: true, force: true });
    }
  });

  it.each([
    [90, "brightgreen"],
    [80, "green"],
    [70, "yellow"],
    [60, "orange"],
    [59, "red"],
  ])("should color %i percent line coverage %s", (percentage, color) => {
    const result = runBadgeGenerator({
      harness: { level: { index: 4 }, score: { earned: 105, max: 105 } },
      tests: { numTotalTests: 5, numPassedTests: 5, numFailedTests: 0 },
      coverage: {
        total: { lines: { pct: percentage }, branches: { pct: 50 } },
      },
    });

    try {
      expect(result.readBadge("coverage.json")).toMatchObject({
        message: `${percentage}%`,
        color,
      });
    } finally {
      rmSync(result.temporaryDirectory, { recursive: true, force: true });
    }
  });

  it("should reject missing and invalid report metrics", () => {
    const harness = { level: { index: 4 }, score: { earned: 105, max: 105 } };
    const tests = { numTotalTests: 5, numPassedTests: 5, numFailedTests: 0 };

    expect(() =>
      runBadgeGenerator({
        harness,
        tests,
        coverage: { total: { lines: { pct: null }, branches: { pct: 97 } } },
      }),
    ).toThrow("missing a required numeric metric");

    expect(() =>
      runBadgeGenerator({
        harness,
        tests,
        coverage: { total: { lines: { pct: 101 }, branches: { pct: 97 } } },
      }),
    ).toThrow("invalid metric values");
  });
});
