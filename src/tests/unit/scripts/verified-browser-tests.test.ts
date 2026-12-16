import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import * as scanCache from "../../../../scripts/sonar-scan-cache.ts";
import {
  browserFingerprint,
  verifyBrowserTests,
} from "../../../../scripts/verified-browser-tests.ts";

describe("verified browser tests", () => {
  test("runs the configured browser command and rejects missing npm", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "browser-command-"));
    const command = path.join(directory, "npm.js");
    const cachePath = path.join(directory, "cache.txt");

    try {
      await writeFile(command, "process.exit(0);");
      vi.stubEnv("npm_execpath", command);

      expect(
        await verifyBrowserTests({
          cachePath,
          getFingerprint: async () => "command",
        }),
      ).toBe(0);

      vi.stubEnv("npm_execpath", "");

      await expect(
        verifyBrowserTests({ cachePath, getFingerprint: async () => "other" }),
      ).rejects.toThrow("Run browser verification through npm");
    } finally {
      vi.unstubAllEnvs();
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("includes browser executable and source inputs in the fingerprint", async () => {
    const directory = await mkdtemp(
      path.join(tmpdir(), "browser-fingerprint-"),
    );

    const executable = path.join(directory, "chromium");

    const fingerprint = vi
      .spyOn(scanCache, "scanInputFingerprint")
      .mockResolvedValue("source");

    try {
      await writeFile(executable, "browser");
      vi.stubEnv("PLAYWRIGHT_CHROMIUM_EXECUTABLE", executable);
      const first = await browserFingerprint();

      expect(first).toMatch(/^[a-f0-9]{64}$/u);

      fingerprint.mockResolvedValue("changed source");
      expect(await browserFingerprint()).not.toBe(first);
      await writeFile(executable, "updated browser binary");
      expect(await browserFingerprint()).not.toBe(first);
    } finally {
      fingerprint.mockRestore();
      vi.unstubAllEnvs();
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("reuses successful results only for identical inputs", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "browser-cache-"));
    const cachePath = path.join(directory, "nested", "cache.txt");
    const execute = vi.fn(() => 0);

    try {
      const options = {
        cachePath,
        execute,
        getFingerprint: async () => "first",
      };

      expect(await verifyBrowserTests(options)).toBe(0);
      expect(await readFile(cachePath, "utf8")).toBe("first");
      expect(await verifyBrowserTests(options)).toBe(0);
      expect(execute).toHaveBeenCalledTimes(1);

      expect(
        await verifyBrowserTests({
          ...options,
          getFingerprint: async () => "second",
        }),
      ).toBe(0);

      expect(execute).toHaveBeenCalledTimes(2);
      expect(await readFile(cachePath, "utf8")).toBe("second");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("runs tests when fingerprinting fails and never caches failures", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "browser-cache-"));
    const cachePath = path.join(directory, "cache.txt");
    const execute = vi.fn(() => 1);

    try {
      expect(
        await verifyBrowserTests({
          cachePath,
          execute,
          getFingerprint: async () => "failed",
        }),
      ).toBe(1);

      await expect(readFile(cachePath, "utf8")).rejects.toThrow();

      expect(
        await verifyBrowserTests({
          cachePath,
          execute,
          getFingerprint: async () => {
            throw new Error("Unavailable");
          },
        }),
      ).toBe(1);

      expect(execute).toHaveBeenCalledTimes(2);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
