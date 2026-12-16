import { describe, expect, test, vi } from "vitest";
import { reportSonarResults } from "../../../../scripts/sonar-results.ts";

describe("SonarQube analysis result reporting", () => {
  test("should reject unresolved findings when zero findings are required", async () => {
    const fetchAnalysis = async (
      input: RequestInfo | URL,
    ): Promise<Response> => {
      const requestUrl = new URL(
        input instanceof Request ? input.url : String(input),
      );

      if (requestUrl.pathname.endsWith("/api/qualitygates/project_status")) {
        return jsonResponse({ projectStatus: { status: "OK" } });
      }

      if (requestUrl.pathname.endsWith("/api/issues/search")) {
        return jsonResponse({
          issues: [
            {
              component: "project:src/example.ts",
              key: "issue",
              message: "Example",
              rule: "typescript:S1",
              severity: "MAJOR",
            },
          ],
          paging: { total: 1 },
        });
      }

      return jsonResponse({ hotspots: [], paging: { total: 0 } });
    };

    await expect(
      reportSonarResults({
        serverUrl: "http://localhost:9000",
        token: "local-sonar-token",
        projectKey: "opfs-media-packager",
        fetchImpl: fetchAnalysis,
        logger: { log: vi.fn(), error: vi.fn() },
        requireZeroFindings: true,
      }),
    ).rejects.toThrow(
      "Resolve SonarQube issues and review security hotspots before committing.",
    );
  });

  test("should list every unresolved issue and hotspot after a passed gate", async () => {
    const fetchAnalysis = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const requestUrl = new URL(
          input instanceof Request ? input.url : String(input),
        );

        if (requestUrl.pathname.endsWith("/api/qualitygates/project_status")) {
          return jsonResponse({ projectStatus: { status: "OK" } });
        }

        if (requestUrl.pathname.endsWith("/api/issues/search")) {
          const pageIndex = Number(requestUrl.searchParams.get("p"));

          const entries = Array.from(
            { length: pageIndex === 1 ? 500 : 1 },
            (_, index) => ({
              component: "opfs-media-packager:src/app/example.ts",
              key: `issue-${index}`,
              line: 12,
              message: "Example issue",
              rule: "typescript:S1",
              severity: "MAJOR",
            }),
          );

          return jsonResponse({ issues: entries, paging: { total: 501 } });
        }

        return jsonResponse({
          hotspots: [
            {
              component: "opfs-media-packager:src/background/example.ts",
              key: "hotspot-1",
              line: 28,
              message: "Review this security-sensitive operation",
              ruleKey: "typescript:S2",
            },
          ],
          paging: { total: 1 },
        });
      },
    );

    const logMessages: string[] = [];

    await reportSonarResults({
      serverUrl: "http://localhost:9000",
      token: "local-sonar-token",
      projectKey: "opfs-media-packager",
      fetchImpl: fetchAnalysis,
      logger: {
        log: (message) => logMessages.push(message),
        error: vi.fn(),
      },
    });

    expect(fetchAnalysis).toHaveBeenCalledTimes(4);

    expect(
      fetchAnalysis.mock.calls.every(
        (call) =>
          new Headers(call[1]?.headers).get("Authorization") ===
          `Basic ${Buffer.from("local-sonar-token:").toString("base64")}`,
      ),
    ).toBe(true);

    expect(logMessages).toContain(
      "[sonar] Existing unresolved findings: 501 issue(s), 1 hotspot(s) awaiting review.",
    );

    expect(logMessages).toContain(
      "[sonar] src/app/example.ts:12 [MAJOR typescript:S1] Example issue",
    );

    expect(logMessages).toContain(
      "[sonar] src/background/example.ts:28 [HOTSPOT typescript:S2] Review this security-sensitive operation",
    );
  });

  test("should fail when SonarQube reports a failed quality gate", async () => {
    const logMessages: string[] = [];

    const fetchAnalysis = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        const requestUrl = new URL(
          input instanceof Request ? input.url : String(input),
        );

        if (requestUrl.pathname.endsWith("/api/qualitygates/project_status")) {
          return jsonResponse({ projectStatus: { status: "ERROR" } });
        }

        return jsonResponse({
          issues: [],
          hotspots: [],
          paging: { total: 0 },
        });
      },
    );

    await expect(
      reportSonarResults({
        serverUrl: "http://localhost:9000",
        token: "local-sonar-token",
        projectKey: "opfs-media-packager",
        fetchImpl: fetchAnalysis,
        logger: { log: (message) => logMessages.push(message), error: vi.fn() },
      }),
    ).rejects.toThrow("SonarQube quality gate status is ERROR.");

    expect(logMessages).toContain(
      "[sonar] Existing unresolved findings: 0 issue(s), 0 hotspot(s) awaiting review.",
    );
  });
});

function jsonResponse(body: object): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });
}
