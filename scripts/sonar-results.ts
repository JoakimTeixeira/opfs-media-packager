import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import {
  externalRecord,
  type ExternalValue,
} from "../src/lib/security/external-values.ts";

interface SonarIssue {
  readonly component: string;
  readonly key: string;
  readonly line?: number;
  readonly message: string;
  readonly rule: string;
  readonly severity: string;
}

interface SonarHotspot {
  readonly component: string;
  readonly key: string;
  readonly line?: number;
  readonly message: string;
  readonly rule: string;
}

interface SonarSearchPage<Value> {
  readonly entries: readonly Value[];
  readonly total: number;
}

interface SonarResultsLogger {
  readonly log: (message: string) => void;
  readonly error: (message: string) => void;
}

interface SonarResultsDependencies {
  readonly serverUrl: string;
  readonly token: string;
  readonly projectKey: string;
  readonly fetchImpl?: typeof fetch;
  readonly logger?: SonarResultsLogger;
}

const SONAR_PAGE_SIZE = 500;

export async function reportSonarResults({
  serverUrl,
  token,
  projectKey,
  fetchImpl = fetch,
  logger = console,
}: SonarResultsDependencies): Promise<void> {
  const [issues, hotspots, qualityGate] = await Promise.all([
    fetchAllPages(
      serverUrl,
      token,
      "api/issues/search",
      "issues",
      "componentKeys",
      projectKey,
      fetchImpl,
      parseIssue,
    ),
    fetchAllPages(
      serverUrl,
      token,
      "api/hotspots/search",
      "hotspots",
      "project",
      projectKey,
      fetchImpl,
      parseHotspot,
      { status: "TO_REVIEW" },
    ),
    fetchSonarJson(
      serverUrl,
      token,
      `api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}`,
      fetchImpl,
    ),
  ]);

  const projectStatus = externalRecord(
    externalRecord(qualityGate)?.projectStatus,
  );

  const gateStatus = projectStatus?.status;

  logger.log(`[sonar] Quality gate: ${String(gateStatus)}.`);

  logger.log(
    `[sonar] Existing unresolved findings: ${issues.length} issue(s), ${hotspots.length} hotspot(s) awaiting review.`,
  );

  issues.forEach((issue) =>
    logger.log(
      formatFinding(
        issue.component,
        issue.line,
        issue.rule,
        issue.severity,
        issue.message,
      ),
    ),
  );

  hotspots.forEach((hotspot) =>
    logger.log(
      formatFinding(
        hotspot.component,
        hotspot.line,
        hotspot.rule,
        "HOTSPOT",
        hotspot.message,
      ),
    ),
  );

  if (gateStatus !== "OK") {
    throw new Error(`SonarQube quality gate status is ${String(gateStatus)}.`);
  }
}

async function fetchAllPages<Value>(
  serverUrl: string,
  token: string,
  path: string,
  collectionName: string,
  projectParameter: string,
  projectKey: string,
  fetchImpl: typeof fetch,
  parseEntry: (value: ExternalValue) => Value,
  additionalParameters: Readonly<Record<string, string>> = {},
): Promise<readonly Value[]> {
  return collectPages(1, []);

  async function collectPages(
    pageIndex: number,
    collectedEntries: readonly Value[],
  ): Promise<readonly Value[]> {
    const page = await fetchSearchPage(
      serverUrl,
      token,
      path,
      collectionName,
      projectParameter,
      projectKey,
      pageIndex,
      fetchImpl,
      parseEntry,
      additionalParameters,
    );

    const nextEntries = [...collectedEntries, ...page.entries];

    if (nextEntries.length >= page.total) {
      return nextEntries;
    }

    if (page.entries.length === 0) {
      throw new Error(`SonarQube returned an empty ${collectionName} page.`);
    }

    return collectPages(pageIndex + 1, nextEntries);
  }
}

async function fetchSearchPage<Value>(
  serverUrl: string,
  token: string,
  path: string,
  collectionName: string,
  projectParameter: string,
  projectKey: string,
  pageIndex: number,
  fetchImpl: typeof fetch,
  parseEntry: (value: ExternalValue) => Value,
  additionalParameters: Readonly<Record<string, string>>,
): Promise<SonarSearchPage<Value>> {
  const query = new URLSearchParams({
    [projectParameter]: projectKey,
    ...additionalParameters,
    p: String(pageIndex),
    ps: String(SONAR_PAGE_SIZE),
    ...(path === "api/issues/search" ? { resolved: "false" } : {}),
  });

  const response = externalRecord(
    await fetchSonarJson(serverUrl, token, `${path}?${query}`, fetchImpl),
  );

  const paging = externalRecord(response?.paging);
  const rawEntries = response?.[collectionName];

  if (!Array.isArray(rawEntries) || typeof paging?.total !== "number") {
    throw new Error(
      `SonarQube returned an invalid ${collectionName} response.`,
    );
  }

  return {
    entries: rawEntries.map(parseEntry),
    total: paging.total,
  };
}

async function fetchSonarJson(
  serverUrl: string,
  token: string,
  path: string,
  fetchImpl: typeof fetch,
): Promise<ExternalValue> {
  const authorization = Buffer.from(`${token}:`).toString("base64");

  const response = await fetchImpl(new URL(path, `${serverUrl}/`), {
    headers: { Authorization: `Basic ${authorization}` },
  });

  if (!response.ok) {
    throw new Error(
      `SonarQube API returned HTTP ${response.status} for ${path}.`,
    );
  }

  return (await response.json()) as ExternalValue;
}

function parseIssue(value: ExternalValue): SonarIssue {
  const issue = externalRecord(value);

  if (
    !issue ||
    typeof issue.component !== "string" ||
    typeof issue.key !== "string" ||
    typeof issue.message !== "string" ||
    typeof issue.rule !== "string" ||
    typeof issue.severity !== "string"
  ) {
    throw new Error("SonarQube returned an invalid issue record.");
  }

  return {
    component: issue.component,
    key: issue.key,
    ...(typeof issue.line === "number" ? { line: issue.line } : {}),
    message: issue.message,
    rule: issue.rule,
    severity: issue.severity,
  };
}

function parseHotspot(value: ExternalValue): SonarHotspot {
  const hotspot = externalRecord(value);

  if (
    !hotspot ||
    typeof hotspot.component !== "string" ||
    typeof hotspot.key !== "string" ||
    typeof hotspot.message !== "string" ||
    typeof hotspot.ruleKey !== "string"
  ) {
    throw new Error("SonarQube returned an invalid hotspot record.");
  }

  return {
    component: hotspot.component,
    key: hotspot.key,
    ...(typeof hotspot.line === "number" ? { line: hotspot.line } : {}),
    message: hotspot.message,
    rule: hotspot.ruleKey,
  };
}

function formatFinding(
  component: string,
  line: number | undefined,
  rule: string,
  severity: string,
  message: string,
): string {
  const sourcePath = component.includes(":")
    ? component.slice(component.indexOf(":") + 1)
    : component;

  const location = line === undefined ? sourcePath : `${sourcePath}:${line}`;

  return `[sonar] ${location} [${severity} ${rule}] ${message}`;
}

async function readProjectKey(): Promise<string> {
  const properties = await readFile(
    resolve("sonar-project.properties"),
    "utf8",
  );

  const projectKey = /^sonar\.projectKey=(.+)$/mu.exec(properties)?.[1]?.trim();

  if (!projectKey) {
    throw new Error("sonar-project.properties has no sonar.projectKey value.");
  }

  return projectKey;
}

async function readToken(): Promise<string> {
  const environmentToken = process.env.SONAR_TOKEN?.trim();

  if (environmentToken) {
    return environmentToken;
  }

  try {
    return (await readFile(resolve(".sonarqube/token"), "utf8")).trim();
  } catch {
    throw new Error("Set SONAR_TOKEN or run npm run sonar:server:start first.");
  }
}

export async function main(): Promise<void> {
  try {
    await reportSonarResults({
      serverUrl: (
        process.env.SONAR_HOST_URL || "http://localhost:9000"
      ).replace(/\/+$/u, ""),
      token: await readToken(),
      projectKey: await readProjectKey(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    console.error(`[sonar] Result verification failed: ${message}`);
    process.exitCode = 1;
  }
}

if (basename(process.argv[1] ?? "") === "sonar-results.ts") {
  void main();
}
