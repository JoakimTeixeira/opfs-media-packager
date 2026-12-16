import path from "node:path";
import {
  coveragePercentage,
  isNonnegativeInteger,
} from "./coverage-objectives.ts";

// Floors protect each product area while the complete product must reach 80%.
export const PRODUCT_AREA_LINE_THRESHOLDS = {
  entry: 80,
  app: 70,
  background: 70,
  content: 65,
  lib: 100,
  "page-track-probe": 65,
  popup: 75,
  track: 95,
} as const;

type ProductArea = keyof typeof PRODUCT_AREA_LINE_THRESHOLDS;

type LineCount = { total: number; covered: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readLines(value: unknown): LineCount {
  if (!isRecord(value) || !isRecord(value.lines)) {
    throw new Error("Missing file line coverage.");
  }

  const { total, covered } = value.lines;

  if (!isNonnegativeInteger(total) || !isNonnegativeInteger(covered)) {
    throw new Error("Invalid file line coverage.");
  }

  if (covered > total) {
    throw new Error("Invalid file line coverage.");
  }

  return { total, covered };
}

export function productAreaCoverage(
  report: unknown,
  root: string,
): Record<ProductArea, LineCount> {
  if (!isRecord(report)) {
    throw new Error("Invalid coverage report.");
  }

  const areas = Object.fromEntries(
    Object.keys(PRODUCT_AREA_LINE_THRESHOLDS).map((area) => [
      area,
      { total: 0, covered: 0 },
    ]),
  ) as Record<ProductArea, LineCount>;

  for (const [file, metrics] of Object.entries(report)) {
    const relative = path
      .relative(path.resolve(root), path.resolve(root, file))
      .split(path.sep)
      .join("/");

    const match = /^src\/(?!tests\/)(.+)\.ts$/u.exec(relative);

    if (!match) {
      continue;
    }

    const segments = match[1].split("/");
    const area = segments.length === 1 ? "entry" : segments[0];

    if (!Object.hasOwn(areas, area)) {
      throw new Error(`Unrecognized product area: ${area}`);
    }

    const lines = readLines(metrics);

    areas[area as ProductArea].total += lines.total;
    areas[area as ProductArea].covered += lines.covered;
  }

  for (const [area, lines] of Object.entries(areas)) {
    if (!lines.total) {
      throw new Error(`No executable lines reported for ${area}.`);
    }
  }

  return areas;
}

export function failedProductAreas(
  areas: Record<ProductArea, LineCount>,
): readonly string[] {
  return (Object.keys(PRODUCT_AREA_LINE_THRESHOLDS) as ProductArea[]).flatMap(
    (area) => {
      const lines = areas[area];
      const threshold = PRODUCT_AREA_LINE_THRESHOLDS[area];

      return lines.covered * 100 < threshold * lines.total
        ? [`${area}: ${coveragePercentage(lines)}% is below ${threshold}%.`]
        : [];
    },
  );
}
