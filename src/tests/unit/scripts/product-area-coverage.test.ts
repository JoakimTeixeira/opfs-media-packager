import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  failedProductAreas,
  productAreaCoverage,
  PRODUCT_AREA_LINE_THRESHOLDS,
} from "../../../../scripts/product-area-coverage.ts";

function completeReport() {
  return Object.fromEntries(
    Object.keys(PRODUCT_AREA_LINE_THRESHOLDS).map((area) => [
      path.join("src", area === "entry" ? "entry.ts" : `${area}/module.ts`),
      { lines: { total: 100, covered: 100 } },
    ]),
  );
}

describe("product area coverage", () => {
  it("checks each source area independently and excludes test files", () => {
    const report = completeReport();

    report[path.join("src", "tests", "unit", "example.ts")] = {
      lines: { total: 100, covered: 0 },
    };

    const areas = productAreaCoverage(report, process.cwd());

    expect(areas.app).toEqual({ total: 100, covered: 100 });
    expect(failedProductAreas(areas)).toEqual([]);
    areas.content.covered = 64;
    expect(failedProductAreas(areas)).toEqual(["content: 64% is below 65%."]);
    areas.content.covered = 65;
    expect(failedProductAreas(areas)).toEqual([]);
  });

  it("rejects incomplete or invalid coverage reports", () => {
    expect(() => productAreaCoverage({}, process.cwd())).toThrow(
      "No executable lines",
    );

    expect(() => productAreaCoverage(null, process.cwd())).toThrow(
      "Invalid coverage report",
    );

    const report = completeReport();

    report[path.join("src", "app", "module.ts")] = {
      lines: { total: 1, covered: 2 },
    };

    expect(() => productAreaCoverage(report, process.cwd())).toThrow(
      "Invalid file line coverage",
    );
  });
});
