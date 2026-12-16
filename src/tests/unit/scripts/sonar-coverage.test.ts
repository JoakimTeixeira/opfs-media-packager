import { describe, expect, it, vi } from "vitest";
import {
  readSonarCoverage,
  validSonarCoverage,
} from "../../../../scripts/sonar-coverage.ts";

describe("SonarQube overall coverage", () => {
  it("reads the overall coverage measure from the project", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        component: { measures: [{ metric: "coverage", value: "80.4" }] },
      }),
    );

    expect(
      await readSonarCoverage(
        "http://localhost:9000",
        "test-token",
        "project",
        fetchImpl,
      ),
    ).toBe(80.4);

    expect(fetchImpl).toHaveBeenCalledWith(
      expect.objectContaining({
        search: "?component=project&metricKeys=coverage",
      }),
      expect.any(Object),
    );
  });

  it("rejects unavailable or invalid coverage", async () => {
    await expect(
      readSonarCoverage(
        "http://localhost:9000",
        "test-token",
        "project",
        vi.fn(async () => new Response("", { status: 503 })),
      ),
    ).rejects.toThrow("503");

    await expect(
      readSonarCoverage(
        "http://localhost:9000",
        "test-token",
        "project",
        vi.fn(async () => Response.json({ component: { measures: [] } })),
      ),
    ).rejects.toThrow("valid overall coverage");

    for (const value of [-1, 101, NaN, "80", null]) {
      expect(() => validSonarCoverage(value)).toThrow("percentage");
    }
  });
});
