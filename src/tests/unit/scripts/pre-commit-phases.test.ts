import { describe, expect, test } from "vitest";
import { runCheckPhase } from "../../../../scripts/pre-commit-phases.ts";

describe("pre-commit check scheduling", () => {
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
