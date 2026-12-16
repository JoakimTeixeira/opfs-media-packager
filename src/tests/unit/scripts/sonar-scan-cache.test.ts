import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  hasMatchingScanCache,
  normalizeLcovReport,
  saveScanCache,
  scanInputFingerprint,
  serverScanFingerprint,
} from "../../../../scripts/sonar-scan-cache.ts";

describe("SonarQube scan cache", () => {
  test("normalizes LCOV record order while preserving coverage changes", () => {
    const first = "SF:a.ts\nDA:1,1\nend_of_record\n";
    const second = "SF:b.ts\nDA:1,0\nend_of_record\n";

    expect(normalizeLcovReport(first + second)).toBe(
      normalizeLcovReport(second + first),
    );

    expect(normalizeLcovReport(first)).toBe(
      normalizeLcovReport(first.replace("DA:1,1", "DA:1,23")),
    );

    expect(normalizeLcovReport(first + second)).not.toBe(
      normalizeLcovReport(first + second.replace("DA:1,0", "DA:1,1")),
    );
  });

  test("invalidates cached scans when source or reports change", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "sonar-cache-"));

    try {
      execFileSync("git", ["init", "--quiet"], { cwd: root });
      await mkdir(path.join(root, "coverage"));
      await mkdir(path.join(root, "reports", "sonarqube"), { recursive: true });
      await writeFile(path.join(root, "source.ts"), "export const value = 1;");
      await writeFile(path.join(root, "coverage", "lcov.info"), "coverage");

      await writeFile(
        path.join(root, "reports", "sonarqube", "eslint-report.json"),
        "[]",
      );

      execFileSync("git", ["add", "source.ts"], { cwd: root });

      const input = await scanInputFingerprint(root);

      expect(await hasMatchingScanCache(root, input, "server")).toBe(false);
      await saveScanCache(root, input, "server");
      expect(await hasMatchingScanCache(root, input, "server")).toBe(true);
      expect(await hasMatchingScanCache(root, input, "changed")).toBe(false);

      await writeFile(path.join(root, "source.ts"), "export const value = 2;");
      expect(await scanInputFingerprint(root)).not.toBe(input);
      await writeFile(path.join(root, "coverage", "lcov.info"), "changed");
      expect(await scanInputFingerprint(root)).not.toBe(input);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("includes server analysis and gate configuration in the fingerprint", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));

      const body = url.pathname.endsWith("/get_by_project")
        ? { qualityGate: { name: "test gate" } }
        : { value: url.pathname };

      return Response.json(body);
    };

    const fingerprint = await serverScanFingerprint(
      "http://localhost:9000",
      "test-token",
      "project",
      fetchImpl,
    );

    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/u);

    await expect(
      serverScanFingerprint(
        "http://localhost:9000",
        "test-token",
        "project",
        async () => new Response(null, { status: 503 }),
      ),
    ).rejects.toThrow("Cannot verify");
  });

  test("rejects incomplete or inaccessible gate configuration", async () => {
    const missingGate: typeof fetch = async () => Response.json({});

    await expect(
      serverScanFingerprint(
        "http://localhost:9000",
        "token",
        "project",
        missingGate,
      ),
    ).rejects.toThrow("quality gate configuration");

    const inaccessibleGate: typeof fetch = async (input) => {
      const url = new URL(String(input));

      if (url.pathname.endsWith("/show")) {
        return new Response(null, { status: 403 });
      }

      return Response.json({ qualityGate: { name: "test gate" } });
    };

    await expect(
      serverScanFingerprint(
        "http://localhost:9000",
        "token",
        "project",
        inaccessibleGate,
      ),
    ).rejects.toThrow("quality gate conditions");
  });
});
