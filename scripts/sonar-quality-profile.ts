import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  externalRecord,
  type ExternalRecord,
} from "../src/lib/security/external-values.ts";

const profileName = "OPFS Media Packager TypeScript";
const profileParentName = "Sonar way core";
const profileLanguage = "ts";
const projectKey = "opfs-media-packager";
const FORM_URL_ENCODED_CONTENT_TYPE = "application/x-www-form-urlencoded";
const profileRulePageSize = 500;

const deactivatedInheritedRuleKeys = [
  "typescript:S6746",
  "typescript:S6750",
  "typescript:S9019",
  "typescript:S9025",
  "typescript:S9026",
  "typescript:S9114",
  "typescript:S9115",
  "typescript:S9128",
  "typescript:S9135",
  "typescript:S6268",
  "typescript:S6789",
  "typescript:S9107",
  "typescript:S9153",
  "typescript:S9163",
  "typescript:S6435",
  "typescript:S6438",
  "typescript:S6439",
  "typescript:S7641",
  "typescript:S7647",
  "typescript:S8951",
  "typescript:S6442",
  "typescript:S6443",
  "typescript:S7654",
  "typescript:S7655",
  "typescript:S7656",
  "typescript:S8984",
  "typescript:S8988",
  "typescript:S6330",
  "typescript:S6332",
] as const;

export async function ensureSonarQualityProfile({
  fetchImpl,
  root,
  serverUrl,
  token,
}: {
  fetchImpl: typeof fetch;
  root: string;
  serverUrl: string;
  token: string;
}): Promise<void> {
  const headers = { Authorization: `Bearer ${token}` };
  const profile = await findQualityProfile({ fetchImpl, headers, serverUrl });

  if (!profile) {
    await restoreQualityProfile({ fetchImpl, headers, root, serverUrl });

    const restoredProfile = await findQualityProfile({
      fetchImpl,
      headers,
      serverUrl,
    });

    if (!restoredProfile) {
      throw new Error(
        "Could not find the restored SonarQube TypeScript profile.",
      );
    }

    await configureSonarQualityProfile({
      fetchImpl,
      headers,
      profile: restoredProfile,
      serverUrl,
    });

    return;
  }

  await configureSonarQualityProfile({
    fetchImpl,
    headers,
    profile,
    serverUrl,
  });
}

async function configureSonarQualityProfile({
  fetchImpl,
  headers,
  profile,
  serverUrl,
}: {
  fetchImpl: typeof fetch;
  headers: Readonly<Record<string, string>>;
  profile: ExternalRecord;
  serverUrl: string;
}): Promise<void> {
  await ensureProfileParent({ fetchImpl, headers, profile, serverUrl });

  await ensureInheritedRuleExceptions({
    fetchImpl,
    headers,
    profile,
    serverUrl,
  });

  await assignProfileToProject({ fetchImpl, headers, serverUrl });
}

async function findQualityProfile({
  fetchImpl,
  headers,
  serverUrl,
}: {
  fetchImpl: typeof fetch;
  headers: Readonly<Record<string, string>>;
  serverUrl: string;
}): Promise<ExternalRecord | null> {
  const searchParameters = new URLSearchParams({
    language: profileLanguage,
    qualityProfile: profileName,
  });

  const response = await fetchImpl(
    `${serverUrl}/api/qualityprofiles/search?${searchParameters}`,
    { headers },
  );

  if (!response.ok) {
    throw new Error(
      `Could not find the SonarQube TypeScript profile (${response.status}).`,
    );
  }

  const responseBody = externalRecord((await response.json()) as unknown);

  const profiles = Array.isArray(responseBody?.profiles)
    ? responseBody.profiles
    : [];

  return (
    profiles
      .map((candidate) => externalRecord(candidate))
      .find((candidate) => candidate?.name === profileName) ?? null
  );
}

async function restoreQualityProfile({
  fetchImpl,
  headers,
  root,
  serverUrl,
}: {
  fetchImpl: typeof fetch;
  headers: Readonly<Record<string, string>>;
  root: string;
  serverUrl: string;
}): Promise<void> {
  const profileBackup = await readFile(
    join(
      root,
      "sonar",
      "quality-profiles",
      "opfs-media-packager-typescript.xml",
    ),
    "utf8",
  );

  const formData = new FormData();

  formData.set(
    "backup",
    new Blob([profileBackup]),
    "opfs-media-packager-typescript.xml",
  );

  const response = await fetchImpl(`${serverUrl}/api/qualityprofiles/restore`, {
    method: "POST",
    headers,
    body: formData,
  });

  if (!response.ok) {
    throw new Error(
      `Could not restore the checked-in SonarQube profile (${response.status}).`,
    );
  }
}

async function ensureProfileParent({
  fetchImpl,
  headers,
  profile,
  serverUrl,
}: {
  fetchImpl: typeof fetch;
  headers: Readonly<Record<string, string>>;
  profile: ExternalRecord;
  serverUrl: string;
}): Promise<void> {
  if (profile.parentName === profileParentName) {
    return;
  }

  const response = await fetchImpl(
    `${serverUrl}/api/qualityprofiles/change_parent`,
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": FORM_URL_ENCODED_CONTENT_TYPE,
      },
      body: new URLSearchParams({
        language: profileLanguage,
        qualityProfile: profileName,
        parentQualityProfile: profileParentName,
      }),
    },
  );

  if (!response.ok) {
    throw new Error(
      `Could not make the SonarQube TypeScript profile inherit from ${profileParentName} (${response.status}).`,
    );
  }
}

async function ensureInheritedRuleExceptions({
  fetchImpl,
  headers,
  profile,
  serverUrl,
}: {
  fetchImpl: typeof fetch;
  headers: Readonly<Record<string, string>>;
  profile: ExternalRecord;
  serverUrl: string;
}): Promise<void> {
  const profileKey = typeof profile.key === "string" ? profile.key : "";

  if (!profileKey) {
    throw new Error("The SonarQube TypeScript profile has no profile key.");
  }

  const activeRuleKeys = await findActiveRuleKeys({
    fetchImpl,
    headers,
    pageNumber: 1,
    profileKey,
    serverUrl,
  });

  for (const ruleKey of deactivatedInheritedRuleKeys) {
    if (!activeRuleKeys.has(ruleKey)) {
      continue;
    }

    const response = await fetchImpl(
      `${serverUrl}/api/qualityprofiles/deactivate_rule`,
      {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": FORM_URL_ENCODED_CONTENT_TYPE,
        },
        body: new URLSearchParams({ key: profileKey, rule: ruleKey }),
      },
    );

    if (!response.ok) {
      throw new Error(
        `Could not deactivate the inherited rule ${ruleKey} (${response.status}).`,
      );
    }
  }
}

async function findActiveRuleKeys({
  fetchImpl,
  headers,
  pageNumber,
  profileKey,
  serverUrl,
  existingRuleKeys = new Set<string>(),
}: {
  fetchImpl: typeof fetch;
  headers: Readonly<Record<string, string>>;
  pageNumber: number;
  profileKey: string;
  serverUrl: string;
  existingRuleKeys?: ReadonlySet<string>;
}): Promise<Set<string>> {
  const searchParameters = new URLSearchParams({
    activation: "true",
    p: String(pageNumber),
    ps: String(profileRulePageSize),
    qprofile: profileKey,
  });

  const response = await fetchImpl(
    `${serverUrl}/api/rules/search?${searchParameters}`,
    { headers },
  );

  if (!response.ok) {
    throw new Error(
      `Could not inspect active SonarQube TypeScript rules (${response.status}).`,
    );
  }

  const responseBody = externalRecord((await response.json()) as unknown);
  const rules = Array.isArray(responseBody?.rules) ? responseBody.rules : [];

  const totalRules =
    typeof responseBody?.total === "number" ? responseBody.total : 0;

  const activeRuleKeys = new Set(existingRuleKeys);

  for (const rule of rules) {
    const ruleRecord = externalRecord(rule);

    if (typeof ruleRecord?.key === "string") {
      activeRuleKeys.add(ruleRecord.key);
    }
  }

  if (pageNumber * profileRulePageSize >= totalRules) {
    return activeRuleKeys;
  }

  return findActiveRuleKeys({
    fetchImpl,
    headers,
    pageNumber: pageNumber + 1,
    profileKey,
    serverUrl,
    existingRuleKeys: activeRuleKeys,
  });
}

async function assignProfileToProject({
  fetchImpl,
  headers,
  serverUrl,
}: {
  fetchImpl: typeof fetch;
  headers: Readonly<Record<string, string>>;
  serverUrl: string;
}): Promise<void> {
  const response = await fetchImpl(
    `${serverUrl}/api/qualityprofiles/add_project`,
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": FORM_URL_ENCODED_CONTENT_TYPE,
      },
      body: new URLSearchParams({
        language: profileLanguage,
        qualityProfile: profileName,
        project: projectKey,
      }),
    },
  );

  if (!response.ok) {
    throw new Error(
      `Could not assign the SonarQube TypeScript profile (${response.status}).`,
    );
  }
}
