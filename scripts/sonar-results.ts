import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { externalRecord } from "../src/lib/security/external-values.ts";
import {
  SonarFindingsError,
  SonarQualityGateFailedError,
} from "./sonar-result-errors.ts";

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

const INVALID_SONAR_ISSUE_ERROR = "SonarQube returned an invalid issue record.";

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
  readonly requireZeroFindings?: boolean;
}

interface SonarSearchOptions<Value> {
  readonly serverUrl: string;
  readonly token: string;
  readonly path: string;
  readonly collectionName: string;
  readonly projectParameter: string;
  readonly projectKey: string;
  readonly fetchImpl: typeof fetch;
  readonly parseEntry: (value: unknown) => Value;
  readonly additionalParameters?: Readonly<Record<string, string>>;
}

interface SonarSearchPageOptions<Value> extends SonarSearchOptions<Value> {
  readonly pageIndex: number;
}

const SONAR_PAGE_SIZE = 500;

export async function reportSonarResults({
  serverUrl,
  token,
  projectKey,
  fetchImpl = fetch,
  logger = console,
  requireZeroFindings = false,
}: SonarResultsDependencies): Promise<void> {
  const [issues, hotspots, qualityGateResponse] = await Promise.all([
    fetchAllPages({
      serverUrl,
      token,
      path: "api/issues/search",
      collectionName: "issues",
      projectParameter: "componentKeys",
      projectKey,
      fetchImpl,
      parseEntry: parseIssue,
    }),
    fetchAllPages({
      serverUrl,
      token,
      path: "api/hotspots/search",
      collectionName: "hotspots",
      projectParameter: "project",
      projectKey,
      fetchImpl,
      parseEntry: parseHotspot,
      additionalParameters: { status: "TO_REVIEW" },
    }),
    fetchSonarJson(
      serverUrl,
      token,
      `api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}`,
      fetchImpl,
    ),
  ]);

  const projectStatus = externalRecord(
    externalRecord(qualityGateResponse)?.projectStatus,
  );

  const qualityGateStatus = projectStatus?.status;

  logger.log(`[sonar] Quality gate: ${String(qualityGateStatus)}.`);

  logger.log(
    `[sonar] Existing unresolved findings: ${issues.length} issue(s), ${hotspots.length} hotspot(s) awaiting review.`,
  );

  for (const issue of issues) {
    logger.log(
      formatFinding(
        issue.component,
        issue.line,
        issue.rule,
        issue.severity,
        issue.message,
      ),
    );
  }

  for (const hotspot of hotspots) {
    logger.log(
      formatFinding(
        hotspot.component,
        hotspot.line,
        hotspot.rule,
        "HOTSPOT",
        hotspot.message,
      ),
    );
  }

  if (qualityGateStatus === "ERROR") {
    throw new SonarQualityGateFailedError();
  }

  if (qualityGateStatus !== "OK") {
    throw new Error(
      `SonarQube quality gate status is ${String(qualityGateStatus)}.`,
    );
  }

  if (requireZeroFindings && (issues.length || hotspots.length)) {
    throw new SonarFindingsError();
  }
}

async function fetchAllPages<Value>(
  searchOptions: SonarSearchOptions<Value>,
): Promise<readonly Value[]> {
  const {
    serverUrl,
    token,
    path,
    collectionName,
    projectParameter,
    projectKey,
    fetchImpl,
    parseEntry,
    additionalParameters = {},
  } = searchOptions;

  return collectPages(1, []);

  async function collectPages(
    pageIndex: number,
    collectedEntries: readonly Value[],
  ): Promise<readonly Value[]> {
    const page = await fetchSearchPage({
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
    });

    const updatedEntries = [...collectedEntries, ...page.entries];

    if (updatedEntries.length >= page.total) {
      return updatedEntries;
    }

    if (page.entries.length === 0) {
      throw new Error(`SonarQube returned an empty ${collectionName} page.`);
    }

    return collectPages(pageIndex + 1, updatedEntries);
  }
}

async function fetchSearchPage<Value>(
  searchOptions: SonarSearchPageOptions<Value>,
): Promise<SonarSearchPage<Value>> {
  const {
    serverUrl,
    token,
    path,
    collectionName,
    projectParameter,
    projectKey,
    pageIndex,
    fetchImpl,
    parseEntry,
    additionalParameters = {},
  } = searchOptions;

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

  const pagination = externalRecord(response?.paging);
  const unparsedEntries = response?.[collectionName];

  if (
    !Array.isArray(unparsedEntries) ||
    typeof pagination?.total !== "number"
  ) {
    throw new TypeError(
      `SonarQube returned an invalid ${collectionName} response.`,
    );
  }

  return {
    entries: unparsedEntries.map(parseEntry),
    total: pagination.total,
  };
}

async function fetchSonarJson(
  serverUrl: string,
  token: string,
  path: string,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  const encodedAuthorization = Buffer.from(`${token}:`).toString("base64");

  const response = await fetchImpl(new URL(path, `${serverUrl}/`), {
    headers: { Authorization: `Basic ${encodedAuthorization}` },
  });

  if (!response.ok) {
    throw new Error(
      `SonarQube API returned HTTP ${response.status} for ${path}.`,
    );
  }

  return (await response.json()) as unknown;
}

function parseIssue(value: unknown): SonarIssue {
  const issue = externalRecord(value);

  if (!issue) {
    throw new TypeError(INVALID_SONAR_ISSUE_ERROR);
  }

  if (
    typeof issue.component !== "string" ||
    typeof issue.key !== "string" ||
    typeof issue.message !== "string"
  ) {
    throw new TypeError(INVALID_SONAR_ISSUE_ERROR);
  }

  if (typeof issue.rule !== "string" || typeof issue.severity !== "string") {
    throw new TypeError(INVALID_SONAR_ISSUE_ERROR);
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

function parseHotspot(value: unknown): SonarHotspot {
  const hotspot = externalRecord(value);

  if (!hotspot) {
    throw new TypeError("SonarQube returned an invalid hotspot record.");
  }

  if (
    typeof hotspot.component !== "string" ||
    typeof hotspot.key !== "string" ||
    typeof hotspot.message !== "string" ||
    typeof hotspot.ruleKey !== "string"
  ) {
    throw new TypeError("SonarQube returned an invalid hotspot record.");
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
    const token = await readFile(resolve(".sonarqube/token"), "utf8");

    return token.trim();
  } catch {
    throw new Error("Set SONAR_TOKEN or run npm run sonar:server:start first.");
  }
}

export async function main(): Promise<void> {
  try {
    const rawServerUrl = process.env.SONAR_HOST_URL || "http://localhost:9000";

    await reportSonarResults({
      serverUrl: trimTrailingSlashes(rawServerUrl),
      token: await readToken(),
      projectKey: await readProjectKey(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    process.stderr.write(`[sonar] Result verification failed: ${message}\n`);
    process.exitCode = 1;
  }
}

function trimTrailingSlashes(value: string): string {
  const pathSegments = value.split("/");

  const lastNonSlashIndex = pathSegments.findLastIndex(
    (segment) => segment.length > 0,
  );

  return pathSegments.slice(0, lastNonSlashIndex + 1).join("/");
}

if (basename(process.argv[1] ?? "") === "sonar-results.ts") {
  await main();
}
