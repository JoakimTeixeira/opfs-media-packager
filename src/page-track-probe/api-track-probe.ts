import type {
  ApiTrackAttempt,
  ApiTrackTemplate,
  ObservedState,
} from "./types.ts";

const HTTP_UNAUTHORIZED_STATUS = 401;
const HTTP_FORBIDDEN_STATUS = 403;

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

function shouldRetryWithAlternateCredentials(
  attempt: ApiTrackAttempt,
): boolean {
  return (
    !attempt.rateLimited &&
    (attempt.status === 0 ||
      attempt.status === HTTP_UNAUTHORIZED_STATUS ||
      attempt.status === HTTP_FORBIDDEN_STATUS)
  );
}

function rememberInitialApiTrackSuccess(
  observedState: ObservedState,
  template: ApiTrackTemplate | null | undefined,
  targetUrl: string,
  headers: Readonly<Record<string, string>>,
  credentialsMode: RequestCredentials,
  attempt: ApiTrackAttempt,
): boolean {
  if (!attempt.ok) {
    return false;
  }

  if (!template) {
    observedState.apiTrackTemplate = Object.freeze({
      url: targetUrl,
      headers: Object.freeze({ ...headers }),
      withCredentials: credentialsMode === "include",
    });
  }

  return true;
}

function rememberAlternateApiTrackSuccess(
  observedState: ObservedState,
  template: ApiTrackTemplate | null | undefined,
  targetUrl: string,
  headers: Readonly<Record<string, string>>,
  credentialsMode: RequestCredentials,
  attempt: ApiTrackAttempt,
): void {
  if (!attempt.ok) {
    return;
  }

  observedState.apiTrackTemplate = Object.freeze({
    url: template?.url || targetUrl,
    headers: Object.freeze({ ...headers }),
    withCredentials: credentialsMode === "include",
    ...(template?.topicIdToken ? { topicIdToken: template.topicIdToken } : {}),
  });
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

    if (
      rememberInitialApiTrackSuccess(
        observedState,
        template,
        targetUrl,
        headers,
        primaryMode,
        firstAttempt,
      )
    ) {
      return firstAttempt;
    }

    const shouldRetryMode = shouldRetryWithAlternateCredentials(firstAttempt);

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

    rememberAlternateApiTrackSuccess(
      observedState,
      template,
      targetUrl,
      headers,
      alternateMode,
      finalAttempt,
    );

    if (!finalAttempt.ok && !finalAttempt.rateLimited && !template) {
      observedState.defaultApiEndpointFailed = true;
    }

    return finalAttempt;
  }

  return Object.freeze({ probeViaApiTrackEndpoint });
}
