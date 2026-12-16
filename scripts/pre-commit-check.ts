import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, mkdir, readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import {
  preCommitPhases,
  runCheckPhase,
  type PreCommitCheck,
} from "./pre-commit-phases.ts";

const MAX_PARALLEL_CHECKS = 2;
const MAX_LIGHT_CHECKS = 4;
const SONAR_STATUS_TIMEOUT_MS = 5_000;

export const GIT_EXECUTABLE =
  process.platform === "win32"
    ? String.raw`C:\Program Files\Git\cmd\git.exe`
    : "/usr/bin/git";

const logDirectory = "reports/pre-commit";

function gitOutput(
  argumentsList: readonly string[],
  directory: string,
): Buffer {
  const result = spawnSync(GIT_EXECUTABLE, [...argumentsList], {
    cwd: directory,
    maxBuffer: 32 * 1024 * 1024,
  });

  if (result.status !== 0) {
    throw new Error(
      `Git could not inspect the index: ${result.stderr.toString()}`,
    );
  }

  return result.stdout;
}

export function stagedFingerprint(directory = process.cwd()): string {
  const unstaged = gitOutput(["diff", "--name-only"], directory);

  const untracked = gitOutput(
    ["ls-files", "--others", "--exclude-standard"],
    directory,
  );

  if (unstaged.length || untracked.length) {
    throw new Error(
      "Stage all intended changes and remove or stage untracked files before committing. The checks must inspect the same files Git will commit.",
    );
  }

  return createHash("sha256")
    .update(gitOutput(["diff", "--cached", "--binary"], directory))
    .digest("hex");
}

export async function checkEnvironment(
  nodeVersion = process.versions.node,
): Promise<void> {
  const workflow = await readFile(".github/workflows/ci.yml", "utf8");

  const versions = new Set(
    [...workflow.matchAll(/node-version:\s*([^\s]+)/gu)].map(
      (match) => match[1],
    ),
  );

  if (versions.size !== 1 || !versions.has(nodeVersion)) {
    throw new Error(
      `Use the Node.js version pinned in CI (${[...versions].join(", ")}). Current version is ${nodeVersion}.`,
    );
  }

  if (!process.env.SONAR_TOKEN?.trim()) {
    await access(".sonarqube/token").catch(() => {
      throw new Error(
        "Start local SonarQube with npm run sonar:server:start or configure SONAR_TOKEN.",
      );
    });
  }

  const serverUrl =
    process.env.SONAR_HOST_URL?.trim() || "http://localhost:9000";

  const response = await fetch(new URL("/api/system/status", serverUrl), {
    signal: AbortSignal.timeout(SONAR_STATUS_TIMEOUT_MS),
  }).catch(() => {
    throw new Error(
      "SonarQube is unreachable. Start it with npm run sonar:server:start.",
    );
  });

  const status = (await response.json()) as { readonly status?: string };

  if (!response.ok || status.status !== "UP") {
    throw new Error(
      "SonarQube is not ready. Wait for the server to start before committing.",
    );
  }
}

export async function runCheck(
  check: PreCommitCheck,
  npmExecutable: string,
  outputDirectory = logDirectory,
): Promise<boolean> {
  const logPath = join(
    outputDirectory,
    `${check.name.replaceAll(":", "-")}.log`,
  );

  const log = createWriteStream(logPath);
  const startedAt = Date.now();

  process.stdout.write(`[pre-commit] Starting ${check.name}\n`);

  const passed = await new Promise<boolean>((resolve) => {
    const child = spawn(
      process.execPath,
      [
        npmExecutable,
        "run",
        check.name === "test:browser" ? "test:browser:verified" : check.name,
        ...check.arguments,
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          ...(check.name === "sonar:analyze"
            ? { SONAR_REQUIRE_ZERO_FINDINGS: "1" }
            : {}),
        },
      },
    );

    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });

    child.on("error", (error) => {
      log.write(`${error.message}\n`);
      resolve(false);
    });

    child.on("close", (code) => resolve(code === 0));
  });

  await new Promise<void>((resolve) => log.end(resolve));

  process.stdout.write(
    `[pre-commit] ${check.name} ${passed ? "passed" : "failed"} (${Math.round((Date.now() - startedAt) / 1000)}s)\n`,
  );

  if (!passed) {
    process.stderr.write(`[pre-commit] See ${logPath} for details.\n`);
  }

  return passed;
}

async function main(): Promise<void> {
  const npmExecutable = process.env.npm_execpath;

  if (!npmExecutable) {
    throw new Error("Run this check through npm run check:precommit.");
  }

  const requireStaged = process.argv.includes("--staged");
  const fingerprint = requireStaged ? stagedFingerprint() : null;

  await checkEnvironment();
  await mkdir(logDirectory, { recursive: true });
  await mkdir("reports/ci-metrics", { recursive: true });

  for (const phase of preCommitPhases) {
    const failures = await runCheckPhase(
      phase,
      (check) => runCheck(check, npmExecutable),
      phase === preCommitPhases[0]
        ? Math.min(MAX_LIGHT_CHECKS, availableParallelism())
        : MAX_PARALLEL_CHECKS,
    );

    if (failures.length) {
      throw new Error(`Checks failed: ${failures.join(", ")}. Commit blocked.`);
    }
  }

  if (requireStaged && stagedFingerprint() !== fingerprint) {
    throw new Error(
      "The staged files changed during verification. Run the checks again.",
    );
  }

  process.stdout.write("[pre-commit] All checks passed.\n");
}

if (
  process.argv[1] &&
  resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main().catch((error: unknown) => {
    process.stderr.write(
      `[pre-commit] ${error instanceof Error ? error.message : String(error)}\n`,
    );

    process.exitCode = 1;
  });
}
