import type {
  GenericPayloadOutcome,
  GenericTopicTemplate,
  LinkedHtmlResult,
  LinkedTopicApiResult,
  LinkedVideoResolution,
  OriginFetchOutcome,
  ProbedStream,
  SupplementaryLinksResolution,
} from "./types.ts";
import { tryParseUrl } from "./link-extraction.ts";
import { extractLinkedHtmlResult } from "./linked-page-html.ts";
import { isOtherTrackUrl } from "../lib/materials/linked-video.ts";
import { linkedTopicApiResult } from "./linked-topic-api-result.ts";

interface LinkedPageResolverDependencies {
  readonly effectiveGenericTopicTemplate: (
    topicId: string,
    sectionId: string,
  ) => GenericTopicTemplate | null;
  readonly fetchOriginResponseWithBackoff: (
    url: string,
    options: RequestInit,
  ) => Promise<OriginFetchOutcome>;
}

const emptyLinkedHtmlResult: LinkedHtmlResult = Object.freeze({
  stream: null,
  iframeUrl: "",
  rateLimited: false,
});

const sidebarRoutePath = /^\/c\/([^/]+)\/sections\/([^/]+)\/lessons\/([^/]+)/i;
const spaceOverviewPath = /^\/c\/([^/]+)\/?$/i;
const MAX_LINKED_CANDIDATES = 3;
const LINKED_ROUTE_SECTION_CAPTURE_INDEX = 2;
const LINKED_ROUTE_TOPIC_CAPTURE_INDEX = 3;

function substituteTemplateIds(
  templateUrl: string,
  fromTopicId: string,
  toTopicId: string,
  fromSectionId: string,
  toSectionId: string,
): string {
  const withTopic = templateUrl.replaceAll(
    fromTopicId,
    encodeURIComponent(toTopicId),
  );

  if (!fromSectionId || !toSectionId) {
    return withTopic;
  }

  return withTopic.replaceAll(fromSectionId, encodeURIComponent(toSectionId));
}

function isLinkedTopicInCurrentSpace(
  parsed: URL,
  linkedTopicRoute: RegExpExecArray,
): boolean {
  const currentRoute =
    sidebarRoutePath.exec(location.pathname) ||
    spaceOverviewPath.exec(location.pathname);

  return (
    linkedTopicRoute[1].toLowerCase() === currentRoute?.[1].toLowerCase() &&
    parsed.origin === location.origin
  );
}

export function createLinkedPageResolver(
  dependencies: LinkedPageResolverDependencies,
) {
  const linkedCandidateCache = new Map<string, LinkedHtmlResult>();

  async function fetchGenericTopicPayload(
    template: GenericTopicTemplate,
    topicId: string,
    sectionId: string,
  ): Promise<GenericPayloadOutcome> {
    const targetUrl = substituteTemplateIds(
      template.url,
      template.topicId,
      topicId,
      template.sectionId,
      sectionId,
    );

    const outcome = await dependencies.fetchOriginResponseWithBackoff(
      targetUrl,
      {
        cache: "no-store",
        credentials:
          template.withCredentials === false ? "same-origin" : "include",
        headers: template.headers,
      },
    );

    if (!outcome.response) {
      return Object.freeze({ payload: null, rateLimited: outcome.rateLimited });
    }

    try {
      return Object.freeze({
        payload: await outcome.response.json(),
        rateLimited: false,
      });
    } catch {
      return Object.freeze({ payload: null, rateLimited: false });
    }
  }

  async function resolveLinkedTopicViaApi(
    parsed: URL,
    linkedTopicRoute: RegExpExecArray,
  ): Promise<LinkedTopicApiResult> {
    if (!isLinkedTopicInCurrentSpace(parsed, linkedTopicRoute)) {
      return Object.freeze({ stream: null, rateLimited: false });
    }

    const template = dependencies.effectiveGenericTopicTemplate(
      linkedTopicRoute[LINKED_ROUTE_TOPIC_CAPTURE_INDEX],
      linkedTopicRoute[LINKED_ROUTE_SECTION_CAPTURE_INDEX],
    );

    if (!template) {
      return Object.freeze({ stream: null, rateLimited: false });
    }

    const fetched = await fetchGenericTopicPayload(
      template,
      linkedTopicRoute[LINKED_ROUTE_TOPIC_CAPTURE_INDEX],
      linkedTopicRoute[LINKED_ROUTE_SECTION_CAPTURE_INDEX],
    );

    return linkedTopicApiResult(parsed, fetched);
  }

  async function resolveLinkedPageHtml(parsed: URL): Promise<LinkedHtmlResult> {
    if (parsed.origin !== location.origin) {
      return emptyLinkedHtmlResult;
    }

    const outcome = await dependencies.fetchOriginResponseWithBackoff(
      parsed.href,
      { cache: "no-store", credentials: "include" },
    );

    if (!outcome.response) {
      return Object.freeze({
        stream: null,
        iframeUrl: "",
        rateLimited: outcome.rateLimited,
      });
    }

    try {
      return extractLinkedHtmlResult(
        await outcome.response.text(),
        parsed.href,
      );
    } catch {
      return emptyLinkedHtmlResult;
    }
  }

  async function resolveSingleLinkedCandidate(
    candidateUrl: string,
  ): Promise<LinkedHtmlResult> {
    const parsed = tryParseUrl(candidateUrl);

    if (!parsed || isOtherTrackUrl(parsed.href, location.href)) {
      return emptyLinkedHtmlResult;
    }

    const cached = linkedCandidateCache.get(parsed.href);

    if (cached) {
      return cached;
    }

    const linkedTopicRoute = sidebarRoutePath.exec(parsed.pathname);

    if (linkedTopicRoute) {
      const viaApi = await resolveLinkedTopicViaApi(parsed, linkedTopicRoute);

      if (viaApi.rateLimited || viaApi.stream) {
        const apiResult = Object.freeze({
          stream: viaApi.stream,
          iframeUrl: "",
          rateLimited: viaApi.rateLimited,
        });

        if (!apiResult.rateLimited) {
          linkedCandidateCache.set(parsed.href, apiResult);
        }

        return apiResult;
      }
    }

    const result = await resolveLinkedPageHtml(parsed);

    if (!result.rateLimited) {
      linkedCandidateCache.set(parsed.href, result);
    }

    return result;
  }

  async function resolveSupplementaryLinksHeadless(
    candidateUrls: readonly string[],
  ): Promise<SupplementaryLinksResolution> {
    const streams: ProbedStream[] = [];
    const unresolvedUrls: string[] = [];

    for (const candidateUrl of new Set(candidateUrls)) {
      if (isOtherTrackUrl(candidateUrl, location.href)) {
        continue;
      }

      const resolved = await resolveSingleLinkedCandidate(candidateUrl);

      if (resolved.rateLimited) {
        return Object.freeze({
          streams: Object.freeze(streams),
          unresolvedUrls: Object.freeze(unresolvedUrls),
          rateLimited: true,
        });
      }

      if (resolved.stream) {
        streams.push(resolved.stream);
        continue;
      }

      unresolvedUrls.push(resolved.iframeUrl || candidateUrl);
    }

    return Object.freeze({
      streams: Object.freeze(streams),
      unresolvedUrls: Object.freeze(unresolvedUrls),
      rateLimited: false,
    });
  }

  async function resolveLinkedVideoHeadless(
    candidateUrls: readonly string[],
  ): Promise<LinkedVideoResolution> {
    const candidates = candidateUrls.slice(0, MAX_LINKED_CANDIDATES);
    const preferredFallbacks: string[] = [];

    for (const candidateUrl of candidates) {
      const resolved = await resolveSingleLinkedCandidate(candidateUrl);

      if (resolved.rateLimited) {
        return Object.freeze({
          stream: null,
          fallbackUrl: "",
          rateLimited: true,
        });
      }

      if (resolved.stream) {
        return Object.freeze({
          stream: resolved.stream,
          fallbackUrl: "",
          rateLimited: false,
        });
      }

      if (resolved.iframeUrl) {
        preferredFallbacks.push(resolved.iframeUrl);
      }
    }

    return Object.freeze({
      stream: null,
      fallbackUrl: preferredFallbacks[0] || candidates[0] || "",
      rateLimited: false,
    });
  }

  return Object.freeze({
    fetchGenericTopicPayload,
    resolveLinkedVideoHeadless,
    resolveSupplementaryLinksHeadless,
  });
}
