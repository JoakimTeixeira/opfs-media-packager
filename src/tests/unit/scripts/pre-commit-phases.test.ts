import { describe, expect, test } from "vitest";
import {
  preCommitPhases,
  runCheckPhase,
} from "../../../../scripts/pre-commit-phases.ts";

describe("pre-commit check scheduling", () => {
  test("runs browser and SonarQube checks together after their prerequisites", () => {
    const phaseOf = (name: string) =>
      preCommitPhases.findIndex((phase) =>
        phase.some((check) => check.name === name),
      );

    expect(phaseOf("build")).toBeGreaterThanOrEqual(0);
    expect(phaseOf("coverage:check")).toBeLessThan(phaseOf("sonar:analyze"));
    expect(phaseOf("lint:sonar-report")).toBeLessThan(phaseOf("sonar:analyze"));
    expect(phaseOf("build")).toBeLessThan(phaseOf("test:browser"));
    expect(phaseOf("test:browser")).toBe(phaseOf("sonar:analyze"));
  });

  test("should limit parallel checks and collect failures", async () => {
    const activity = { running: 0, peak: 0 };

    const checks = ["first", "second", "third"].map((name) => ({
      name,
      arguments: [],
    }));

    const failures = await runCheckPhase(
      checks,
      async (check) => {
        activity.running++;
        activity.peak = Math.max(activity.peak, activity.running);
        await Promise.resolve();
        activity.running--;

        return check.name !== "second";
      },
      2,
    );

    expect(activity.peak).toBe(2);
    expect(activity.running).toBe(0);
    expect(failures).toEqual(["second"]);
  });

  test("should report rejected checks and reject invalid concurrency", async () => {
    const checks = [{ name: "broken", arguments: [] }];

    await expect(
      runCheckPhase(
        checks,
        async () => {
          throw new Error("Unavailable");
        },
        1,
      ),
    ).resolves.toEqual(["broken"]);

    await expect(runCheckPhase(checks, async () => true, 0)).rejects.toThrow(
      "Check concurrency must be a positive integer.",
    );
  });
});
