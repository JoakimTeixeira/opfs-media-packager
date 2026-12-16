import { describe, expect, test, vi } from "vitest";

import {
  runSonarLocal,
  type SonarLocalFs,
  type SonarLocalOptions,
} from "../../../../scripts/sonar-local.ts";
import { runSonarScan } from "../../../../scripts/sonar-scan.ts";

describe("local SonarQube server bootstrap", () => {
  test("should seed local credentials and save a scanner token after the server starts", async () => {
    const files = new Map<string, string>();
    const chmod = vi.fn(async () => undefined);

    const fileSystem: SonarLocalFs = {
      chmod,
      mkdir: async () => undefined,
      readFile: async (path) => {
        const value = files.get(path.replaceAll("\\", "/"));

        if (value === undefined) {
          throw Object.assign(new Error("Missing file"), { code: "ENOENT" });
        }

        return value;
      },
      writeFile: async (path, data) => {
        files.set(path.replaceAll("\\", "/"), data);
      },
    };

    const compose = vi.fn(() => ({ status: 0 }));

    const requests: { path: string; authorization: string; body: string }[] =
      [];

    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };

    const fetchImpl = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const requestUrl = new URL(
          input instanceof Request ? input.url : String(input),
        );

        const authorization =
          new Headers(init?.headers).get("Authorization") ?? "";

        const body = String(init?.body ?? "");

        requests.push({ path: requestUrl.pathname, authorization, body });

        if (requestUrl.pathname === "/api/system/status") {
          return jsonResponse({ status: "UP" });
        }

        if (requestUrl.pathname === "/api/authentication/validate") {
          return jsonResponse({ valid: authorization.startsWith("Basic ") });
        }

        if (requestUrl.pathname === "/api/users/change_password") {
          return new Response(null, { status: 204 });
        }

        if (requestUrl.pathname === "/api/user_tokens/revoke") {
          return new Response(null, { status: 204 });
        }

        if (requestUrl.pathname === "/api/user_tokens/generate") {
          return jsonResponse({ token: "local-sonar-token" });
        }

        if (requestUrl.pathname === "/api/qualityprofiles/search") {
          return jsonResponse({
            profiles: [
              {
                key: "opfs-profile",
                name: "OPFS Media Packager TypeScript",
                parentName: "Unmanaged profile",
              },
            ],
          });
        }

        if (requestUrl.pathname === "/api/qualityprofiles/change_parent") {
          return new Response(null, { status: 204 });
        }

        if (requestUrl.pathname === "/api/rules/search") {
          return jsonResponse({
            total: 1,
            rules: [{ key: "typescript:S6746" }],
          });
        }

        if (requestUrl.pathname === "/api/qualityprofiles/deactivate_rule") {
          return new Response(null, { status: 204 });
        }

        if (requestUrl.pathname === "/api/qualityprofiles/add_project") {
          return new Response(null, { status: 204 });
        }

        if (requestUrl.pathname === "/api/qualitygates/list") {
          return jsonResponse({
            qualitygates: [{ name: "OPFS Media Packager" }],
          });
        }

        if (requestUrl.pathname === "/api/qualitygates/show") {
          return jsonResponse({
            conditions: [
              {
                id: "violation-condition",
                metric: "new_violations",
                op: "GT",
                error: "2",
              },
              { metric: "new_coverage", op: "LT", error: "80" },
              {
                metric: "new_duplicated_lines_density",
                op: "GT",
                error: "3",
              },
            ],
          });
        }

        if (
          requestUrl.pathname === "/api/qualitygates/update_condition" ||
          requestUrl.pathname === "/api/qualitygates/create_condition"
        ) {
          return new Response(null, { status: 204 });
        }

        if (requestUrl.pathname === "/api/qualitygates/select") {
          return new Response(null, { status: 204 });
        }

        return new Response(null, { status: 404 });
      },
    );

    await runSonarLocal({
      action: "start",
      environment: {},
      fetchImpl,
      fsImpl: fileSystem,
      logger,
      platform: "linux",
      root: "/workspace",
      sleep: async () => undefined,
      spawnSyncImpl: compose as unknown as NonNullable<
        SonarLocalOptions["spawnSyncImpl"]
      >,
    });

    const passwordFile = files.get("/workspace/.sonarqube/admin-password");

    expect(passwordFile).toMatch(/^OPFS![\w-]{32}\n$/u);

    expect(files.get("/workspace/.sonarqube/token")).toBe(
      "local-sonar-token\n",
    );

    expect(chmod).toHaveBeenCalledTimes(2);

    expect(requests.map(({ path }) => path)).toEqual([
      "/api/system/status",
      "/api/users/change_password",
      "/api/user_tokens/revoke",
      "/api/user_tokens/generate",
      "/api/qualityprofiles/search",
      "/api/qualityprofiles/change_parent",
      "/api/rules/search",
      "/api/qualityprofiles/deactivate_rule",
      "/api/qualityprofiles/add_project",
      "/api/qualitygates/list",
      "/api/qualitygates/show",
      "/api/qualitygates/update_condition",
      "/api/qualitygates/create_condition",
      "/api/qualitygates/select",
    ]);

    expect(requests[1]?.body).toContain("previousPassword=admin");
    expect(requests[5]?.body).toContain("parentQualityProfile=Sonar+way+core");
    expect(requests[7]?.body).toContain("typescript%3AS6746");
    expect(requests[11]?.body).toContain("id=violation-condition");
    expect(requests[11]?.body).toContain("error=0");
    expect(requests[12]?.body).toContain("metric=coverage");
    expect(requests[12]?.body).toContain("error=80");

    expect(logger.log).toHaveBeenCalledWith(
      expect.stringContaining("user token was stored"),
    );

    expect(logger.log).not.toHaveBeenCalledWith(
      expect.stringContaining("local-sonar-token"),
    );
  });

  test("should pass the saved local token to the scanner when no environment token exists", async () => {
    const scanImpl = vi.fn(async () => undefined);

    const fileSystem: SonarLocalFs = {
      chmod: async () => undefined,
      mkdir: async () => undefined,
      readFile: async () => "saved-local-token\n",
      writeFile: async () => undefined,
    };

    await runSonarScan({
      environment: { SONAR_HOST_URL: "http://sonar.local:9000/" },
      fsImpl: fileSystem,
      root: "/workspace",
      scanImpl,
    });

    expect(scanImpl).toHaveBeenCalledWith({
      serverUrl: "http://sonar.local:9000",
      token: "saved-local-token",
    });
  });
});

function jsonResponse(body: object): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });
}
