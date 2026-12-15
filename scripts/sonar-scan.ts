import { scan } from "@sonar/scan";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { readOptionalSecret } from "./sonar-local-credentials.ts";
import { reportSonarResults } from "./sonar-results.ts";
import type { SonarLocalFs } from "./sonar-local.ts";
import type { ThrownValue } from "../src/lib/security/external-values.ts";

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

function errorMessage(error: ThrownValue): string {
  return error instanceof Error ? error.message : String(error);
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
    (error: ThrownValue) => error,
  );

  if (scanError) {
    console.error(
      `[sonar] Scanner execution failed: ${errorMessage(scanError)}`,
    );
  }

  const resultsError = await (async () => {
    if (!projectKey || !token) {
      throw new Error(
        "Project key or SonarQube token is unavailable for result reporting.",
      );
    }

    await reportSonarResults({ serverUrl, token, projectKey });
  })().then(
    () => undefined,
    (error: ThrownValue) => error,
  );

  if (resultsError) {
    console.error(
      `[sonar] Result reporting failed: ${errorMessage(resultsError)}`,
    );
  }

  if (scanError || resultsError) {
    process.exitCode = 1;
  }
}
