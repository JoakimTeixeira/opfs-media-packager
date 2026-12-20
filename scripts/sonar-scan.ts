import { scan } from "@sonar/scan";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { externalRecord } from "../src/lib/security/external-values.ts";
import { coverageInputFingerprint } from "./coverage-input-fingerprint.ts";
import { readOptionalSecret } from "./sonar-local-credentials.ts";
import { readSonarCoverage, validSonarCoverage } from "./sonar-coverage.ts";
import {
  hasMatchingScanCache,
  saveScanCache,
  scanInputFingerprint,
  serverScanFingerprint,
} from "./sonar-scan-cache.ts";
import {
  SonarFindingsError,
  SonarQualityGateFailedError,
} from "./sonar-result-errors.ts";
import { reportSonarResults } from "./sonar-results.ts";
import type { SonarLocalFs } from "./sonar-local.ts";

export interface SonarScanOptions {
  environment?: NodeJS.ProcessEnv;
  fsImpl?: Pick<SonarLocalFs, "readFile">;
  root?: string;
  scanImpl?: typeof scan;
}

export async function runSonarScan({
  environment = process.env,
  fsImpl = { readFile: (path, encoding) => readFile(path, encoding) },
  root = process.cwd(),
  scanImpl = scan,
}: SonarScanOptions = {}): Promise<void> {
  const serverUrl = removeTrailingSlashes(
    environment.SONAR_HOST_URL?.trim() || "http://localhost:9000",
  );

  const token =
    environment.SONAR_TOKEN?.trim() ||
    (await readOptionalSecret(join(root, ".sonarqube", "token"), fsImpl));

  if (!token) {
    throw new Error(
      "No SonarQube token is configured. Run `npm run sonar:server:start` or set SONAR_TOKEN.",
    );
  }

  await scanImpl({ serverUrl, token });
}

function removeTrailingSlashes(value: string): string {
  return value.replace(/\/(?=[?#]|$)/, "");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function prepareScanCache(
  root: string,
  serverUrl: string,
  token: string,
  projectKey: string,
): Promise<{ input: string; hit: boolean } | undefined> {
  try {
    const [input, server] = await Promise.all([
      scanInputFingerprint(root),
      serverScanFingerprint(serverUrl, token, projectKey),
    ]);

    return { input, hit: await hasMatchingScanCache(root, input, server) };
  } catch {
    return undefined;
  }
}

function cacheEnabled(environment: NodeJS.ProcessEnv): boolean {
  return (
    environment.SONAR_REQUIRE_ZERO_FINDINGS === "1" &&
    environment.SONAR_FORCE_SCAN !== "1"
  );
}

async function saveSuccessfulScanCache(
  cache: { input: string; hit: boolean } | undefined,
  serverUrl: string,
  token: string | undefined,
  projectKey: string | undefined,
): Promise<void> {
  if (!cache || cache.hit || !token || !projectKey) {
    return;
  }

  const server = await serverScanFingerprint(
    serverUrl,
    token,
    projectKey,
  ).catch(() => undefined);

  if (server) {
    await saveScanCache(process.cwd(), cache.input, server).catch(
      () => undefined,
    );
  }
}

function hasValidCoverageNumber(value: unknown): boolean {
  try {
    return typeof value === "number" && validSonarCoverage(value) >= 0;
  } catch {
    return false;
  }
}

function parseBadgeRecord(text: string): Record<string, unknown> | null {
  try {
    return externalRecord(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

function shouldPreserveSonarBadge(
  previousText: string,
  status: "OK" | "ERROR",
  coverage: number | undefined,
  inputFingerprint: string | undefined,
): boolean {
  if (!previousText || !inputFingerprint || coverage === undefined) {
    return false;
  }

  const record = parseBadgeRecord(previousText);

  if (!record) {
    return false;
  }

  return (
    record.status === status &&
    record.inputFingerprint === inputFingerprint &&
    hasValidCoverageNumber(record.coverage)
  );
}

export async function recordSonarBadge(
  badgePath: string,
  scanError: unknown,
  resultsError: unknown,
  coverage?: number,
  inputFingerprint?: string,
): Promise<void> {
  const status = badgeStatus(scanError, resultsError);

  if (!status) {
    return;
  }

  const normalizedCoverage =
    coverage === undefined ? undefined : validSonarCoverage(coverage);

  const previous = await readFile(badgePath, "utf8").catch(() => "");

  if (
    shouldPreserveSonarBadge(
      previous,
      status,
      normalizedCoverage,
      inputFingerprint,
    )
  ) {
    return;
  }

  const content = `${JSON.stringify(
    {
      status,
      coverage: normalizedCoverage,
      inputFingerprint,
    },
    null,
    2,
  )}\n`;

  if (previous !== content) {
    await writeFile(badgePath, content);
  }
}

function badgeStatus(
  scanError: unknown,
  resultsError: unknown,
): "OK" | "ERROR" | undefined {
  if (resultsError instanceof SonarQualityGateFailedError) {
    return "ERROR";
  }

  if (!scanError && resultsError instanceof SonarFindingsError) {
    return "OK";
  }

  return scanError || resultsError ? undefined : "OK";
}

if (basename(process.argv[1] ?? "") === "sonar-scan.ts") {
  const environment = process.env;

  const serverUrl = removeTrailingSlashes(
    environment.SONAR_HOST_URL?.trim() || "http://localhost:9000",
  );

  const properties = await readFile("sonar-project.properties", "utf8");
  const projectKey = /^sonar\.projectKey=(.+)$/mu.exec(properties)?.[1]?.trim();

  const token =
    environment.SONAR_TOKEN?.trim() ||
    (await readOptionalSecret(join(process.cwd(), ".sonarqube", "token"), {
      readFile: (path, encoding) => readFile(path, encoding),
    }));

  const cache =
    cacheEnabled(environment) && projectKey && token
      ? await prepareScanCache(process.cwd(), serverUrl, token, projectKey)
      : undefined;

  if (cache?.hit) {
    process.stdout.write(
      "[sonar] Reusing identical verified local analysis.\n",
    );
  }

  const scanError = cache?.hit
    ? undefined
    : await runSonarScan().then(
        () => undefined,
        (error: unknown) => error,
      );

  if (scanError) {
    process.stderr.write(
      `[sonar] Scanner execution failed: ${errorMessage(scanError)}\n`,
    );
  }

  const resultsError = await (async () => {
    if (!projectKey || !token) {
      throw new Error(
        "Project key or SonarQube token is unavailable for result reporting.",
      );
    }

    await reportSonarResults({
      serverUrl,
      token,
      projectKey,
      requireZeroFindings: environment.SONAR_REQUIRE_ZERO_FINDINGS === "1",
    });
  })().then(
    () => undefined,
    (error: unknown) => error,
  );

  if (resultsError) {
    process.stderr.write(
      `[sonar] Result reporting failed: ${errorMessage(resultsError)}\n`,
    );
  }

  if (scanError || resultsError) {
    process.exitCode = 1;
  }

  const coverage =
    badgeStatus(scanError, resultsError) && projectKey && token
      ? await readSonarCoverage(serverUrl, token, projectKey)
      : undefined;

  await recordSonarBadge(
    join(process.cwd(), "sonar", "quality-gate-badge.json"),
    scanError,
    resultsError,
    coverage,
    coverage === undefined
      ? undefined
      : await coverageInputFingerprint(process.cwd()),
  );

  if (!scanError && !resultsError) {
    await saveSuccessfulScanCache(cache, serverUrl, token, projectKey);
  }
}
