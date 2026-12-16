import { scan } from "@sonar/scan";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { readOptionalSecret } from "./sonar-local-credentials.ts";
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

export async function recordSonarBadge(
  badgePath: string,
  scanError: unknown,
  resultsError: unknown,
): Promise<void> {
  const status = badgeStatus(scanError, resultsError);

  if (!status) {
    return;
  }

  const content = `${JSON.stringify({ status }, null, 2)}\n`;
  const previous = await readFile(badgePath, "utf8").catch(() => "");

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

  const scanError = await runSonarScan().then(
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

  await recordSonarBadge(
    join(process.cwd(), "sonar", "quality-gate-badge.json"),
    scanError,
    resultsError,
  );
}
