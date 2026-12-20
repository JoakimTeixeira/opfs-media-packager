import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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

  test("preserves existing coverage when status and input fingerprint match", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "sonar-badge-"));
    const badgePath = path.join(directory, "badge.json");

    const readStatus = async () =>
      JSON.parse(await readFile(badgePath, "utf8"));

    try {
      await recordSonarBadge(
        badgePath,
        undefined,
        undefined,
        80.7,
        "fingerprint-a",
      );

      await recordSonarBadge(
        badgePath,
        undefined,
        undefined,
        80.6,
        "fingerprint-a",
      );

      expect(await readStatus()).toEqual({
        status: "OK",
        coverage: 80.7,
        inputFingerprint: "fingerprint-a",
      });

      await recordSonarBadge(
        badgePath,
        undefined,
        undefined,
        80.8,
        "fingerprint-a",
      );

      expect(await readStatus()).toEqual({
        status: "OK",
        coverage: 80.7,
        inputFingerprint: "fingerprint-a",
      });

      await recordSonarBadge(
        badgePath,
        undefined,
        undefined,
        81.2,
        "fingerprint-b",
      );

      expect(await readStatus()).toEqual({
        status: "OK",
        coverage: 81.2,
        inputFingerprint: "fingerprint-b",
      });

      await recordSonarBadge(
        badgePath,
        new Error("Scanner failed"),
        new SonarQualityGateFailedError(),
        80.9,
        "fingerprint-b",
      );

      expect(await readStatus()).toEqual({
        status: "ERROR",
        coverage: 80.9,
        inputFingerprint: "fingerprint-b",
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("overwrites malformed or incomplete badge records", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "sonar-badge-"));
    const badgePath = path.join(directory, "badge.json");

    const readStatus = async () =>
      JSON.parse(await readFile(badgePath, "utf8"));

    try {
      await writeFile(badgePath, "{not-valid-json");

      await recordSonarBadge(
        badgePath,
        undefined,
        undefined,
        80.5,
        "fingerprint-c",
      );

      expect(await readStatus()).toEqual({
        status: "OK",
        coverage: 80.5,
        inputFingerprint: "fingerprint-c",
      });

      await writeFile(badgePath, JSON.stringify(["not-an-object"]));

      await recordSonarBadge(
        badgePath,
        undefined,
        undefined,
        80.5,
        "fingerprint-c",
      );

      expect(await readStatus()).toEqual({
        status: "OK",
        coverage: 80.5,
        inputFingerprint: "fingerprint-c",
      });

      await writeFile(
        badgePath,
        JSON.stringify({
          status: "OK",
          coverage: 150,
          inputFingerprint: "fingerprint-c",
        }),
      );

      await recordSonarBadge(
        badgePath,
        undefined,
        undefined,
        80.5,
        "fingerprint-c",
      );

      expect(await readStatus()).toEqual({
        status: "OK",
        coverage: 80.5,
        inputFingerprint: "fingerprint-c",
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
