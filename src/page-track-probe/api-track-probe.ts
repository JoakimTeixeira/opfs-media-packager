import type {
  ApiTrackAttempt,
  ApiTrackTemplate,
  ObservedState,
} from "./types.ts";

interface ApiTrackProbeDependencies {
  readonly observedState: ObservedState;
  readonly getOrigin: () => string;
  readonly fetchApiTrackWithBackoff: (
    targetUrl: string,
    credentialsMode: RequestCredentials,
    headers: Readonly<Record<string, string>>,
    topicId: string,
  ) => Promise<ApiTrackAttempt>;
}

export function createApiTrackProbe({
  observedState,
  getOrigin,
  fetchApiTrackWithBackoff,
}: ApiTrackProbeDependencies) {
  const apiContentPath = /(?:^|\/)cursos\/conteudo\/(\d+)\.json(?:[?#]|$)/;

  function scanPerformanceResourcesOnce(): void {
    if (observedState.scannedPerformanceResources) {
      return;
    }

    observedState.scannedPerformanceResources = true;

    if (
      observedState.apiTrackTemplate ||
      typeof performance?.getEntriesByType !== "function"
    ) {
      return;
    }

    const entry = performance
      .getEntriesByType("resource")
      .find((item) => apiContentPath.test(item.name || ""));

    if (!entry?.name) {
      return;
    }

    observedState.apiTrackTemplate = Object.freeze({
      url: entry.name,
      headers: Object.freeze({}),
      withCredentials: false,
    });
  }

  function apiTrackTargetUrl(
    template: Pick<ApiTrackTemplate, "url" | "topicIdToken"> | null,
    topicId: string,
  ): string {
    if (!template?.url) {
      return new URL(`/cursos/conteudo/${topicId}.json`, getOrigin()).href;
    }

    if (template.topicIdToken) {
      return template.url.replaceAll(
        template.topicIdToken,
        encodeURIComponent(topicId),
      );
    }

    return template.url.replace(
      /(cursos\/conteudo\/)\d+(\.json)/,
      `$1${topicId}$2`,
    );
  }

  async function probeViaApiTrackEndpoint(
    topicId: string,
  ): Promise<ApiTrackAttempt> {
    scanPerformanceResourcesOnce();
    const template = observedState.apiTrackTemplate;

    if (!template && observedState.defaultApiEndpointFailed) {
      return Object.freeze({ ok: false, status: 0, stream: null });
    }

    const targetUrl = apiTrackTargetUrl(template, topicId);
    const headers = template?.headers || {};

    const primaryMode: RequestCredentials = template?.withCredentials
      ? "include"
      : "same-origin";

    const firstAttempt = await fetchApiTrackWithBackoff(
      targetUrl,
      primaryMode,
      headers,
      topicId,
    );

    if (firstAttempt.ok) {
      if (!template) {
        observedState.apiTrackTemplate = Object.freeze({
          url: targetUrl,
          headers: Object.freeze({ ...headers }),
          withCredentials: primaryMode === "include",
        });
      }

      return firstAttempt;
    }

    const shouldRetryMode =
      !firstAttempt.rateLimited &&
      (firstAttempt.status === 0 ||
        firstAttempt.status === 401 ||
        firstAttempt.status === 403);

    const alternateMode: RequestCredentials =
      primaryMode === "include" ? "same-origin" : "include";

    const finalAttempt = shouldRetryMode
      ? await fetchApiTrackWithBackoff(
          targetUrl,
          alternateMode,
          headers,
          topicId,
        )
      : firstAttempt;

    if (finalAttempt.ok) {
      observedState.apiTrackTemplate = Object.freeze({
        url: template?.url || targetUrl,
        headers: Object.freeze({ ...headers }),
        withCredentials: alternateMode === "include",
        ...(template?.topicIdToken
          ? { topicIdToken: template.topicIdToken }
          : {}),
      });
    }

    if (!finalAttempt.ok && !finalAttempt.rateLimited && !template) {
      observedState.defaultApiEndpointFailed = true;
    }

    return finalAttempt;
  }

  return Object.freeze({ probeViaApiTrackEndpoint });
}
