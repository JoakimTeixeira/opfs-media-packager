import { spawnSync } from "node:child_process";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  externalRecord,
  type ExternalValue,
  type ThrownValue,
} from "../src/lib/security/external-values.ts";
import {
  createLocalToken,
  isValidToken,
  readOptionalSecret,
} from "./sonar-local-credentials.ts";
import { ensureLocalSonarConfiguration } from "./sonar-local-configuration.ts";

const defaultRoot = process.cwd();
const projectName = "opfs-media-packager";

export interface SonarLocalFs {
  chmod: (path: string, mode: number) => Promise<void>;
  mkdir: (
    path: string,
    options?: { recursive?: boolean },
  ) => Promise<string | undefined>;
  readFile: (path: string, encoding: BufferEncoding) => Promise<string>;
  writeFile: (
    path: string,
    data: string,
    options?: { encoding?: BufferEncoding; mode?: number },
  ) => Promise<void>;
}

export interface SonarLocalOptions {
  action?: string;
  environment?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  fsImpl?: SonarLocalFs;
  logger?: Pick<Console, "log" | "warn" | "error">;
  platform?: NodeJS.Platform;
  root?: string;
  sleep?: (milliseconds: number) => Promise<void>;
  spawnSyncImpl?: typeof spawnSync;
}

const defaultFs: SonarLocalFs = {
  chmod: (path, mode) => chmod(path, mode),
  mkdir: (path, options) => mkdir(path, options),
  readFile: (path, encoding) => readFile(path, encoding),
  writeFile: (path, data, options) => writeFile(path, data, options),
};

export async function runSonarLocal(
  options: SonarLocalOptions = {},
): Promise<void> {
  const {
    action = process.argv[2] ?? "status",
    environment = process.env,
    fetchImpl = fetch,
    fsImpl = defaultFs,
    logger = console,
    platform = process.platform,
    root = defaultRoot,
    sleep = delay,
    spawnSyncImpl = spawnSync,
  } = options;

  const stateDirectory = join(root, ".sonarqube");
  const tokenPath = join(stateDirectory, "token");
  const passwordPath = join(stateDirectory, "admin-password");
  const composeFile = join(root, "docker-compose.sonar.yml");
  const port = environment.SONAR_PORT?.trim() || "9000";

  const serverUrl = removeTrailingSlashes(
    environment.SONAR_HOST_URL?.trim() || `http://localhost:${port}`,
  );

  if (action === "start") {
    compose(["up", "-d", "sonarqube"], { composeFile, root, spawnSyncImpl });

    logger.log(`[sonar-local] Waiting for ${serverUrl} ...`);
    await waitUntilReady(serverUrl, { fetchImpl, sleep });

    const configuredToken = environment.SONAR_TOKEN?.trim();

    if (configuredToken) {
      if (!(await isValidToken(serverUrl, configuredToken, fetchImpl))) {
        throw new Error("The configured SonarQube token is invalid.");
      }

      logger.log("[sonar-local] Server is ready; SONAR_TOKEN is valid.");

      await ensureLocalSonarConfiguration({
        fetchImpl,
        root,
        serverUrl,
        token: configuredToken,
      });

      return;
    }

    const storedToken = await readOptionalSecret(tokenPath, fsImpl);

    if (
      storedToken &&
      (await isValidToken(serverUrl, storedToken, fetchImpl))
    ) {
      logger.log(
        `[sonar-local] Server is ready; using the token stored at ${tokenPath}.`,
      );

      await ensureLocalSonarConfiguration({
        fetchImpl,
        root,
        serverUrl,
        token: storedToken,
      });

      return;
    }

    if (storedToken) {
      logger.warn(
        "[sonar-local] The stored token is stale; rotating local credentials.",
      );
    }

    const token = await createLocalToken({
      environment,
      fetchImpl,
      fsImpl,
      serverUrl,
      passwordPath,
      platform,
      stateDirectory,
      tokenPath,
    });

    logger.log(
      `[sonar-local] Server is ready; a user token was stored at ${tokenPath}.`,
    );

    await ensureLocalSonarConfiguration({ fetchImpl, root, serverUrl, token });

    return;
  }

  if (action === "stop") {
    compose(["stop", "sonarqube"], { composeFile, root, spawnSyncImpl });

    logger.log(
      "[sonar-local] SonarQube stopped; local data volumes were preserved.",
    );

    return;
  }

  if (action === "status") {
    compose(["ps", "sonarqube"], { composeFile, root, spawnSyncImpl });
    await printServerStatus(serverUrl, fetchImpl, logger);

    return;
  }

  throw new Error(`Unknown sonar-local action: ${action}`);
}

export function compose(
  args: readonly string[],
  {
    composeFile = join(defaultRoot, "docker-compose.sonar.yml"),
    root = defaultRoot,
    spawnSyncImpl = spawnSync,
  }: {
    composeFile?: string;
    root?: string;
    spawnSyncImpl?: typeof spawnSync;
  } = {},
): void {
  const candidates = [
    { command: "docker", prefix: ["compose"] },
    { command: "docker-compose", prefix: [] },
  ];

  const invocation = candidates.find((candidate) => {
    const result = spawnSyncImpl(
      candidate.command,
      [...candidate.prefix, "version"],
      { encoding: "utf8", stdio: "pipe" },
    );

    return result.status === 0;
  });

  if (!invocation) {
    throw new Error(
      "Docker Compose is unavailable. Start Docker Desktop and install Compose.",
    );
  }

  const result = spawnSyncImpl(
    invocation.command,
    [
      ...invocation.prefix,
      "--project-name",
      projectName,
      "--file",
      composeFile,
      ...args,
    ],
    { cwd: root, stdio: "inherit" },
  );

  if (result.error) {
    throw new Error(`Docker Compose could not start: ${result.error.message}`);
  }

  if (result.status !== 0) {
    throw new Error(
      `Docker Compose exited with status ${String(result.status)}.`,
    );
  }
}

export async function waitUntilReady(
  serverUrl: string,
  {
    fetchImpl = fetch,
    maxAttempts = 120,
    sleep = delay,
  }: {
    fetchImpl?: typeof fetch;
    maxAttempts?: number;
    sleep?: (milliseconds: number) => Promise<void>;
  } = {},
): Promise<void> {
  const checkAttempt = async (attemptsRemaining: number): Promise<boolean> => {
    if (await isServerReady(serverUrl, fetchImpl)) {
      return true;
    }

    await sleep(2_000);

    return attemptsRemaining > 1 ? checkAttempt(attemptsRemaining - 1) : false;
  };

  if (maxAttempts > 0 && (await checkAttempt(maxAttempts))) {
    return;
  }

  throw new Error(`Timed out waiting for SonarQube at ${serverUrl}.`);
}

async function isServerReady(
  serverUrl: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl(`${serverUrl}/api/system/status`);

    if (!response.ok) {
      return false;
    }

    const status = externalRecord((await response.json()) as ExternalValue);

    return status?.status === "UP";
  } catch {
    // The local SonarQube service can refuse connections while Elasticsearch starts.
    return false;
  }
}

export async function printServerStatus(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch,
  logger: Pick<Console, "log"> = console,
): Promise<void> {
  try {
    const response = await fetchImpl(`${serverUrl}/api/system/status`);

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }

    const status = externalRecord((await response.json()) as ExternalValue);

    logger.log(
      `[sonar-local] Server status: ${typeof status?.status === "string" ? status.status : "unknown"} (${typeof status?.version === "string" ? status.version : "unknown"}).`,
    );
  } catch (error) {
    const thrownValue = error as ThrownValue;

    throw new Error(
      `Server is unavailable at ${serverUrl}: ${errorMessage(thrownValue)}`,
      { cause: thrownValue },
    );
  }
}

function errorMessage(error: ThrownValue): string {
  return error instanceof Error ? error.message : String(error);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function removeTrailingSlashes(value: string): string {
  return value.replace(/\/$/u, "").replace(/\/$/u, "").replace(/\/$/u, "");
}

if (basename(process.argv[1] ?? "") === "sonar-local.ts") {
  try {
    await runSonarLocal();
  } catch (error) {
    const thrownValue = error as ThrownValue;

    console.error(`[sonar-local] ${errorMessage(thrownValue)}`);

    process.exitCode = 1;
  }
}
