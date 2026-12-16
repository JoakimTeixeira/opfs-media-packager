import { externalRecord } from "../src/lib/security/external-values.ts";
import { ensureSonarQualityProfile } from "./sonar-quality-profile.ts";

const gateName = "OPFS Media Packager";
const projectKey = "opfs-media-packager";

export async function ensureLocalSonarConfiguration({
  fetchImpl = fetch,
  root = process.cwd(),
  serverUrl,
  token,
}: {
  fetchImpl?: typeof fetch;
  root?: string;
  serverUrl: string;
  token: string;
}): Promise<void> {
  await ensureSonarQualityProfile({ fetchImpl, root, serverUrl, token });
  await ensureQualityGate({ fetchImpl, serverUrl, token });
}

async function ensureQualityGate({
  fetchImpl,
  serverUrl,
  token,
}: {
  fetchImpl: typeof fetch;
  serverUrl: string;
  token: string;
}): Promise<void> {
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };

  const listResponse = await fetchImpl(`${serverUrl}/api/qualitygates/list`, {
    headers,
  });

  if (!listResponse.ok) {
    throw new Error(
      `Could not list SonarQube quality gates (${listResponse.status}).`,
    );
  }

  const listBody = externalRecord((await listResponse.json()) as unknown);

  const gates = Array.isArray(listBody?.qualitygates)
    ? listBody.qualitygates
    : [];

  const gateExists = gates.some(
    (gate) => externalRecord(gate)?.name === gateName,
  );

  if (!gateExists) {
    const createResponse = await fetchImpl(
      `${serverUrl}/api/qualitygates/create`,
      {
        method: "POST",
        headers,
        body: new URLSearchParams({ name: gateName }),
      },
    );

    if (!createResponse.ok) {
      throw new Error(
        `Could not create the SonarQube quality gate (${createResponse.status}).`,
      );
    }
  }

  const showResponse = await fetchImpl(
    `${serverUrl}/api/qualitygates/show?name=${encodeURIComponent(gateName)}`,
    { headers },
  );

  if (!showResponse.ok) {
    throw new Error(
      `Could not inspect the SonarQube quality gate (${showResponse.status}).`,
    );
  }

  const showBody = externalRecord((await showResponse.json()) as unknown);

  const conditions = Array.isArray(showBody?.conditions)
    ? showBody.conditions
    : [];

  const requiredConditions = [
    { metric: "new_violations", op: "GT", error: "0" },
    { metric: "new_coverage", op: "LT", error: "80" },
    { metric: "coverage", op: "LT", error: "80" },
    { metric: "new_duplicated_lines_density", op: "GT", error: "3" },
  ];

  for (const requiredCondition of requiredConditions) {
    await ensureQualityGateCondition({
      conditions,
      fetchImpl,
      qualityGateName: gateName,
      headers,
      requiredCondition,
      serverUrl,
    });
  }

  const selectResponse = await fetchImpl(
    `${serverUrl}/api/qualitygates/select`,
    {
      method: "POST",
      headers,
      body: new URLSearchParams({ gateName, projectKey }),
    },
  );

  if (!selectResponse.ok) {
    throw new Error(
      `Could not assign the SonarQube quality gate (${selectResponse.status}).`,
    );
  }
}

async function ensureQualityGateCondition({
  conditions,
  fetchImpl,
  qualityGateName,
  headers,
  requiredCondition,
  serverUrl,
}: {
  conditions: unknown[];
  fetchImpl: typeof fetch;
  qualityGateName: string;
  headers: Record<string, string>;
  requiredCondition: { metric: string; op: string; error: string };
  serverUrl: string;
}): Promise<void> {
  const existingCondition = conditions
    .map((condition) => externalRecord(condition))
    .find((condition) => condition?.metric === requiredCondition.metric);

  const existingConditionId =
    typeof existingCondition?.id === "string"
      ? existingCondition.id
      : undefined;

  if (
    existingCondition?.op === requiredCondition.op &&
    String(existingCondition.error) === requiredCondition.error
  ) {
    return;
  }

  const action = existingConditionId ? "update_condition" : "create_condition";

  const parameters = existingConditionId
    ? { id: existingConditionId, ...requiredCondition }
    : { gateName: qualityGateName, ...requiredCondition };

  const conditionResponse = await fetchImpl(
    `${serverUrl}/api/qualitygates/${action}`,
    {
      method: "POST",
      headers,
      body: new URLSearchParams(parameters),
    },
  );

  if (!conditionResponse.ok) {
    throw new Error(
      `Could not configure ${requiredCondition.metric} on the SonarQube quality gate (${conditionResponse.status}).`,
    );
  }
}
