import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";
import { GIT_EXECUTABLE } from "./pre-commit-check.ts";
import { scanInputFingerprint } from "./sonar-scan-cache.ts";

const CACHE_PATH = "reports/playwright/verified-input.txt";

export async function browserFingerprint(): Promise<string> {
  const executable =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || chromium.executablePath();

  const executableStat = await stat(executable);

  const vendor = execFileSync(GIT_EXECUTABLE, [
    "ls-files",
    "--stage",
    "--",
    "vendor",
  ]);

  const input = await scanInputFingerprint(process.cwd());

  return createHash("sha256")
    .update(input)
    .update(vendor)
    .update(
      JSON.stringify([
        executable,
        executableStat.size,
        executableStat.mtimeMs,
        process.env.CI,
        process.argv.slice(2),
      ]),
    )
    .digest("hex");
}

function runBrowserTests(): number {
  const npm = process.env.npm_execpath;

  if (!npm) {
    throw new Error("Run browser verification through npm.");
  }

  return (
    spawnSync(
      process.execPath,
      [npm, "run", "test:browser", "--", ...process.argv.slice(2)],
      { stdio: "inherit" },
    ).status ?? 1
  );
}

export async function verifyBrowserTests({
  cachePath = CACHE_PATH,
  getFingerprint = browserFingerprint,
  execute = runBrowserTests,
}: {
  cachePath?: string;
  getFingerprint?: () => Promise<string>;
  execute?: () => number;
} = {}): Promise<number> {
  const fingerprint = await getFingerprint().catch(() => undefined);
  const previous = await readFile(cachePath, "utf8").catch(() => "");

  const reportAvailable =
    cachePath !== CACHE_PATH ||
    (await access("reports/ci-metrics/playwright-results.json").then(
      () => true,
      () => false,
    ));

  if (fingerprint && previous === fingerprint && reportAvailable) {
    process.stdout.write(
      "[browser] Reusing identical successful browser tests.\n",
    );

    return 0;
  }

  const exitCode = execute();

  if (exitCode === 0 && fingerprint) {
    await mkdir(path.dirname(cachePath), { recursive: true });
    await writeFile(cachePath, fingerprint);
  }

  return exitCode;
}

if (path.basename(process.argv[1] ?? "") === "verified-browser-tests.ts") {
  process.exitCode = await verifyBrowserTests();
}
