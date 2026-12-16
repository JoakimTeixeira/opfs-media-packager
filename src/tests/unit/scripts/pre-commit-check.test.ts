import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  checkEnvironment,
  GIT_EXECUTABLE,
  runCheck,
  stagedFingerprint,
} from "../../../../scripts/pre-commit-check.ts";

const temporaryDirectories: string[] = [];

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "pre-commit-test-"));

  temporaryDirectories.push(directory);

  return directory;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();

  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("pre-commit prerequisites", () => {
  test("should reject a Node version different from CI", async () => {
    await expect(checkEnvironment("0.0.0")).rejects.toThrow(
      "Use the Node.js version pinned in CI",
    );
  });

  test("should require a ready SonarQube server", async () => {
    const workflow = await readFile(".github/workflows/ci.yml", "utf8");
    const version = /node-version:\s*([^\s]+)/u.exec(workflow)?.[1];

    expect(version).toBeDefined();
    vi.stubEnv("SONAR_TOKEN", "test-token");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: "UP" }))),
    );

    await expect(checkEnvironment(version)).resolves.toBeUndefined();

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ status: "STARTING" })),
        ),
    );

    await expect(checkEnvironment(version)).rejects.toThrow(
      "SonarQube is not ready",
    );

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));

    await expect(checkEnvironment(version)).rejects.toThrow(
      "SonarQube is unreachable",
    );
  });

  test("should reject unstaged files and fingerprint staged changes", async () => {
    const directory = await createTemporaryDirectory();

    expect(
      spawnSync(GIT_EXECUTABLE, ["init", "--quiet"], { cwd: directory }).status,
    ).toBe(0);

    const file = join(directory, "example.txt");

    await writeFile(file, "first");

    expect(() => stagedFingerprint(directory)).toThrow(
      "Stage all intended changes",
    );

    expect(
      spawnSync(GIT_EXECUTABLE, ["add", "example.txt"], { cwd: directory })
        .status,
    ).toBe(0);

    const fingerprint = stagedFingerprint(directory);

    expect(stagedFingerprint(directory)).toBe(fingerprint);
    await writeFile(file, "second");

    expect(() => stagedFingerprint(directory)).toThrow(
      "Stage all intended changes",
    );
  }, 30000);

  test("should record check output and return the child exit status", async () => {
    const directory = await createTemporaryDirectory();
    const npmStub = join(directory, "npm-stub.mjs");

    await writeFile(
      npmStub,
      'process.stdout.write("check output"); process.exitCode = process.argv[3] === "fail" ? 1 : 0;',
    );

    await expect(
      runCheck({ name: "pass", arguments: [] }, npmStub, directory),
    ).resolves.toBe(true);

    await expect(
      runCheck({ name: "fail", arguments: [] }, npmStub, directory),
    ).resolves.toBe(false);

    expect(await readFile(join(directory, "pass.log"), "utf8")).toContain(
      "check output",
    );
  }, 30000);
});
