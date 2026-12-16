import { randomBytes } from "node:crypto";
import { externalRecord } from "../src/lib/security/external-values.ts";
import type { SonarLocalFs } from "./sonar-local.ts";

const localTokenName = "opfs-media-packager-local";
const LOCAL_ADMIN_USERNAME = "admin";
const INITIAL_LOCAL_ADMIN_PASSWORD = "admin";
const FORM_URL_ENCODED_CONTENT_TYPE = "application/x-www-form-urlencoded";
const notFoundHttpStatus = 404;
const privateSecretFilePermissions = 0o600;

export async function createLocalToken({
  environment,
  fetchImpl,
  fsImpl,
  serverUrl,
  passwordPath,
  platform,
  stateDirectory,
  tokenPath,
}: {
  environment: NodeJS.ProcessEnv;
  fetchImpl: typeof fetch;
  fsImpl: SonarLocalFs;
  serverUrl: string;
  passwordPath: string;
  platform: NodeJS.Platform;
  stateDirectory: string;
  tokenPath: string;
}): Promise<string> {
  await fsImpl.mkdir(stateDirectory, { recursive: true });
  const configuredPassword = environment.SONAR_ADMIN_PASSWORD?.trim();
  const storedPassword = await readOptionalSecret(passwordPath, fsImpl);
  const existingPassword = configuredPassword || storedPassword;

  const validExistingPassword =
    existingPassword &&
    (await isValidAdminPassword(serverUrl, existingPassword, fetchImpl))
      ? existingPassword
      : undefined;

  if (configuredPassword && !validExistingPassword) {
    throw new Error("SONAR_ADMIN_PASSWORD is invalid.");
  }

  const adminPassword =
    validExistingPassword ??
    (await initializeAdminPassword({
      fetchImpl,
      fsImpl,
      platform,
      passwordPath,
      serverUrl,
    }));

  await revokePreviousToken(serverUrl, adminPassword, fetchImpl);

  return generateLocalToken({
    adminPassword,
    fetchImpl,
    fsImpl,
    platform,
    serverUrl,
    tokenPath,
  });
}

async function initializeAdminPassword({
  fetchImpl,
  fsImpl,
  platform,
  passwordPath,
  serverUrl,
}: {
  fetchImpl: typeof fetch;
  fsImpl: SonarLocalFs;
  platform: NodeJS.Platform;
  passwordPath: string;
  serverUrl: string;
}): Promise<string> {
  const generatedPassword = `OPFS!${randomBytes(24).toString("base64url")}`;

  const response = await fetchImpl(`${serverUrl}/api/users/change_password`, {
    method: "POST",
    headers: {
      Authorization: basicAuth(
        LOCAL_ADMIN_USERNAME,
        INITIAL_LOCAL_ADMIN_PASSWORD,
      ),
      "Content-Type": FORM_URL_ENCODED_CONTENT_TYPE,
    },
    body: new URLSearchParams({
      login: LOCAL_ADMIN_USERNAME,
      password: generatedPassword,
      previousPassword: INITIAL_LOCAL_ADMIN_PASSWORD,
    }),
  });

  if (!response.ok) {
    throw new Error(
      "Could not initialize the local admin account. Set SONAR_ADMIN_PASSWORD when the account already has a password, or reset the local SonarQube data volume.",
    );
  }

  await writeSecret(passwordPath, generatedPassword, fsImpl, platform);

  return generatedPassword;
}

async function revokePreviousToken(
  serverUrl: string,
  adminPassword: string,
  fetchImpl: typeof fetch,
): Promise<void> {
  const response = await fetchImpl(`${serverUrl}/api/user_tokens/revoke`, {
    method: "POST",
    headers: {
      Authorization: basicAuth(LOCAL_ADMIN_USERNAME, adminPassword),
      "Content-Type": FORM_URL_ENCODED_CONTENT_TYPE,
    },
    body: new URLSearchParams({ name: localTokenName }),
  });

  if (response.ok || response.status === notFoundHttpStatus) {
    return;
  }

  throw new Error(
    `Could not revoke the previous local token (${response.status}).`,
  );
}

async function generateLocalToken({
  adminPassword,
  fetchImpl,
  fsImpl,
  platform,
  serverUrl,
  tokenPath,
}: {
  adminPassword: string;
  fetchImpl: typeof fetch;
  fsImpl: SonarLocalFs;
  platform: NodeJS.Platform;
  serverUrl: string;
  tokenPath: string;
}): Promise<string> {
  const response = await fetchImpl(`${serverUrl}/api/user_tokens/generate`, {
    method: "POST",
    headers: {
      Authorization: basicAuth(LOCAL_ADMIN_USERNAME, adminPassword),
      "Content-Type": FORM_URL_ENCODED_CONTENT_TYPE,
    },
    body: new URLSearchParams({ name: localTokenName, type: "USER_TOKEN" }),
  });

  if (!response.ok) {
    throw new Error(
      `Could not generate a local user token (${response.status}).`,
    );
  }

  const responseBody = externalRecord((await response.json()) as unknown);
  const token = responseBody?.token;

  if (typeof token !== "string" || token.length === 0) {
    throw new Error("SonarQube did not return a local user token.");
  }

  await writeSecret(tokenPath, token, fsImpl, platform);

  return token;
}

export async function isValidToken(
  serverUrl: string,
  token: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const response = await fetchImpl(`${serverUrl}/api/authentication/validate`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  return readAuthenticationResult(response);
}

async function isValidAdminPassword(
  serverUrl: string,
  password: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const response = await fetchImpl(`${serverUrl}/api/authentication/validate`, {
    headers: { Authorization: basicAuth(LOCAL_ADMIN_USERNAME, password) },
  });

  return readAuthenticationResult(response);
}

async function readAuthenticationResult(response: Response): Promise<boolean> {
  if (!response.ok) {
    return false;
  }

  const result = externalRecord((await response.json()) as unknown);

  return result?.valid === true;
}

export async function readOptionalSecret(
  path: string,
  fsImpl: Pick<SonarLocalFs, "readFile">,
): Promise<string | undefined> {
  try {
    const secret = await fsImpl.readFile(path, "utf8");

    return secret.trim() || undefined;
  } catch (error) {
    if (isMissingFile(error)) {
      return undefined;
    }

    throw error;
  }
}

function isMissingFile(error: unknown): boolean {
  return externalRecord(error)?.code === "ENOENT";
}

async function writeSecret(
  path: string,
  value: string,
  fsImpl: Pick<SonarLocalFs, "writeFile" | "chmod">,
  platform: NodeJS.Platform,
): Promise<void> {
  await fsImpl.writeFile(path, `${value}\n`, {
    encoding: "utf8",
    mode: privateSecretFilePermissions,
  });

  if (platform !== "win32") {
    await fsImpl.chmod(path, privateSecretFilePermissions);
  }
}

function basicAuth(username: string, password: string): string {
  const credentials = `${username}:${password}`;

  const encodedCredentials = Buffer.from(credentials, "utf8").toString(
    "base64",
  );

  return `Basic ${encodedCredentials}`;
}
