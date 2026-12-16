import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  SonarFindingsError,
  SonarQualityGateFailedError,
} from "../../../../scripts/sonar-result-errors.ts";
import { recordSonarBadge } from "../../../../scripts/sonar-scan.ts";

describe("SonarQube badge status", () => {
  test("records confirmed gate results and retains the last result on errors", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "sonar-badge-"));
    const badgePath = path.join(directory, "badge.json");

    const readStatus = async () =>
      JSON.parse(await readFile(badgePath, "utf8"));

    try {
      await recordSonarBadge(badgePath, undefined, undefined);
      expect(await readStatus()).toEqual({ status: "OK" });

      await recordSonarBadge(
        badgePath,
        new Error("Scanner failed"),
        new SonarQualityGateFailedError(),
      );

      expect(await readStatus()).toEqual({ status: "ERROR" });

      await recordSonarBadge(
        badgePath,
        new Error("Connection failed"),
        undefined,
      );

      expect(await readStatus()).toEqual({ status: "ERROR" });

      await recordSonarBadge(
        badgePath,
        undefined,
        new Error("Invalid response"),
      );

      expect(await readStatus()).toEqual({ status: "ERROR" });

      await recordSonarBadge(badgePath, undefined, new SonarFindingsError());
      expect(await readStatus()).toEqual({ status: "OK" });

      await recordSonarBadge(badgePath, undefined, undefined);
      expect(await readStatus()).toEqual({ status: "OK" });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
