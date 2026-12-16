import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { GIT_EXECUTABLE } from "./pre-commit-check.ts";

const CACHE_PATH = "reports/sonarqube/scan-cache.json";
const SERVER_TIMEOUT_MS = 5_000;

const INPUT_REPORTS = [
  "coverage/lcov.info",
  "reports/sonarqube/eslint-report.json",
];

export function normalizeLcovReport(report: string): string {
  return report
    .replace(
      /^(DA:\d+,)(\d+)/gmu,
      (_match, prefix, hits: string) => `${prefix}${Number(hits) > 0 ? 1 : 0}`,
    )
    .replace(
      /^FNDA:(\d+),/gmu,
      (_match, hits: string) => `FNDA:${Number(hits) > 0 ? 1 : 0},`,
    )
    .replace(
      /^(BRDA:\d+,\d+,\d+,)(-|\d+)$/gmu,
      (_match, prefix, hits: string) =>
        `${prefix}${hits !== "-" && Number(hits) > 0 ? 1 : 0}`,
    )
    .split("end_of_record")
    .map((record) => record.trim())
    .filter(Boolean)
    .sort((first, second) => first.localeCompare(second, "en"))
    .join("\nend_of_record\n");
}

export async function scanInputFingerprint(root: string): Promise<string> {
  const files = execFileSync(GIT_EXECUTABLE, ["ls-files", "-z"], {
    cwd: root,
    maxBuffer: 32 * 1024 * 1024,
  })
    .toString("utf8")
    .split("\0")
    .filter((file) => file && !file.startsWith("vendor/"))
    .sort((first, second) => first.localeCompare(second, "en"));

  const hash = createHash("sha256").update(process.version);

  for (const file of [...files, ...INPUT_REPORTS]) {
    hash.update(JSON.stringify(file));
    const content = await readFile(path.join(root, file));

    hash.update(
      file === "coverage/lcov.info"
        ? normalizeLcovReport(content.toString("utf8"))
        : content,
    );
  }

  return hash.digest("hex");
}

export async function serverScanFingerprint(
  serverUrl: string,
  token: string,
  projectKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const project = encodeURIComponent(projectKey);

  const endpoints = [
    "api/server/version",
    `api/project_analyses/search?project=${project}&ps=1`,
    `api/qualityprofiles/search?project=${project}`,
    `api/qualitygates/project_status?projectKey=${project}`,
    `api/qualitygates/get_by_project?project=${project}`,
  ];

  const responses = await Promise.all(
    endpoints.map(async (endpoint) => {
      const response = await fetchImpl(new URL(endpoint, `${serverUrl}/`), {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(SERVER_TIMEOUT_MS),
      });

      if (!response.ok) {
        throw new Error("Cannot verify SonarQube scan cache.");
      }

      return response.text();
    }),
  );

  const gate = JSON.parse(responses[4]) as { qualityGate?: { name?: string } };

  if (!gate.qualityGate?.name) {
    throw new Error("Cannot verify SonarQube quality gate configuration.");
  }

  const gateResponse = await fetchImpl(
    new URL(
      `api/qualitygates/show?name=${encodeURIComponent(gate.qualityGate.name)}`,
      `${serverUrl}/`,
    ),
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(SERVER_TIMEOUT_MS),
    },
  );

  if (!gateResponse.ok) {
    throw new Error("Cannot verify SonarQube quality gate conditions.");
  }

  responses.push(await gateResponse.text());

  return createHash("sha256")
    .update(JSON.stringify([serverUrl, projectKey, responses]))
    .digest("hex");
}

export async function hasMatchingScanCache(
  root: string,
  input: string,
  server: string,
): Promise<boolean> {
  const content = await readFile(path.join(root, CACHE_PATH), "utf8").catch(
    () => "",
  );

  return content === JSON.stringify({ input, server });
}

export async function saveScanCache(
  root: string,
  input: string,
  server: string,
): Promise<void> {
  const destination = path.join(root, CACHE_PATH);

  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify({ input, server }));
}
