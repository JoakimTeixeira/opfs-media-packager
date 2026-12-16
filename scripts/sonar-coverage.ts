import { externalRecord } from "../src/lib/security/external-values.ts";

const SONAR_REQUEST_TIMEOUT_MS = 5000;

export function validSonarCoverage(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 100
  ) {
    throw new Error("SonarQube coverage must be a percentage from 0 to 100.");
  }

  return value;
}

export async function readSonarCoverage(
  serverUrl: string,
  token: string,
  projectKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const url = new URL("/api/measures/component", serverUrl);

  url.searchParams.set("component", projectKey);
  url.searchParams.set("metricKeys", "coverage");

  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(SONAR_REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Could not read SonarQube coverage (${response.status}).`);
  }

  const body = externalRecord((await response.json()) as unknown);
  const component = externalRecord(body?.component);
  const measures = Array.isArray(component?.measures) ? component.measures : [];

  const coverage = measures
    .map((measure) => externalRecord(measure))
    .find((measure) => measure?.metric === "coverage");

  if (
    typeof coverage?.value !== "string" ||
    !/^\d+(?:\.\d+)?$/u.test(coverage.value)
  ) {
    throw new Error("SonarQube did not return valid overall coverage.");
  }

  return validSonarCoverage(Number(coverage.value));
}
