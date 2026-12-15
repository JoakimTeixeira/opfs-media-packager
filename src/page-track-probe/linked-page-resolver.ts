import type {
  GenericPayloadOutcome,
  GenericTopicTemplate,
  LinkedHtmlResult,
  LinkedTopicApiResult,
  LinkedVideoResolution,
  OriginFetchOutcome,
  PropsMediaAndTitle,
} from "./types.ts";
import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import { extractDocumentsFromPayload } from "./topic-payload.ts";
import {
  extractMediaFromJson,
  m3u8Pattern,
  subtitlePattern,
} from "./media-extraction.ts";
import {
  cleanCandidateUrl,
  cleanLinkedPageTitle,
  decodeHtmlEntities,
  extractPropsTitle,
  extractTitleFromHtml,
  isObjectRecord,
  isSafeHttpsUrl,
  scoreLinkedVideoUrl,
  scoreManifestUrl,
  tryParseJson,
  tryParseUrl,
} from "./link-extraction.ts";
import { isOtherTrackUrl } from "../lib/materials/linked-video.ts";
import { isStoryboardSubtitleUrl } from "../lib/subtitles/subtitle-tracks.ts";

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

export function createLinkedPageResolver(
  dependencies: LinkedPageResolverDependencies,
) {
  function extractPropsMediaAndTitle(
    html: string,
    pageUrl: string,
  ): PropsMediaAndTitle {
    const entries = [...html.matchAll(/data-props=(["'])([\s\S]*?)\1/gi)]
      .filter((match) => Boolean(match[2]) && match[2].length <= 4_000_000)
      .map((match) => tryParseJson(decodeHtmlEntities(match[2])))
      .filter(isObjectRecord);

    const mediaResults = entries.map(extractMediaFromJson);

    const mediaUrl =
      mediaResults.map((item) => item.mediaUrl).find(Boolean) || "";

    const subtitles = mediaResults.flatMap((item) => [...item.subtitles]);
    const title = entries.map(extractPropsTitle).find(Boolean) || "";

    const documents =
      entries
        .map((entry) => extractDocumentsFromPayload(entry, title, pageUrl))
        .find((item): item is TopicCompanionDocuments => item !== null) || null;

    return Object.freeze({ mediaUrl, subtitles, title, documents });
  }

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
    const currentRoute =
      sidebarRoutePath.exec(location.pathname) ||
      spaceOverviewPath.exec(location.pathname);

    if (
      linkedTopicRoute[1].toLowerCase() !== currentRoute?.[1].toLowerCase() ||
      parsed.origin !== location.origin
    ) {
      return Object.freeze({ stream: null, rateLimited: false });
    }

    const template = dependencies.effectiveGenericTopicTemplate(
      linkedTopicRoute[3],
      linkedTopicRoute[2],
    );

    if (!template) {
      return Object.freeze({ stream: null, rateLimited: false });
    }

    const fetched = await fetchGenericTopicPayload(
      template,
      linkedTopicRoute[3],
      linkedTopicRoute[2],
    );

    if (fetched.rateLimited || !fetched.payload) {
      return Object.freeze({ stream: null, rateLimited: fetched.rateLimited });
    }

    const media = extractMediaFromJson(fetched.payload);
    const record = isObjectRecord(fetched.payload) ? fetched.payload : null;
    const nestedTopic = isObjectRecord(record?.lesson) ? record.lesson : null;
    const nestedPost = isObjectRecord(record?.post) ? record.post : null;

    const rawLinkedTitle =
      record?.name ||
      record?.title ||
      nestedTopic?.name ||
      nestedPost?.name ||
      "";

    const linkedTitle = cleanLinkedPageTitle(
      typeof rawLinkedTitle === "string" ? rawLinkedTitle : "",
    );

    const documents = extractDocumentsFromPayload(
      fetched.payload,
      linkedTitle,
      parsed.href,
    );

    if (!media.mediaUrl && !documents) {
      return Object.freeze({ stream: null, rateLimited: false });
    }

    return Object.freeze({
      stream: Object.freeze({
        url: "",
        mediaUrl: media.mediaUrl,
        subtitles: media.subtitles,
        linkedTitle,
        sourceUrl: parsed.href,
        ...(documents ? { documents } : {}),
      }),
      rateLimited: false,
    });
  }

  function hasHtmlVideoPlayerMarker(html: string): boolean {
    return /<(?:video|media-theme|hls-video|mux-video)\b|data-component=["']VideoPlayer["']/i.test(
      html,
    );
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
      const rawHtml = await outcome.response.text();
      const propsResult = extractPropsMediaAndTitle(rawHtml, parsed.href);
      const html = decodeHtmlEntities(rawHtml);

      const manifests = [
        ...(propsResult.mediaUrl ? [propsResult.mediaUrl] : []),
        ...[...html.matchAll(m3u8Pattern)]
          .map((match) => cleanCandidateUrl(match[0]))
          .filter(isSafeHttpsUrl),
      ].sort((left, right) => scoreManifestUrl(right) - scoreManifestUrl(left));

      const linkedTitle = propsResult.title || extractTitleFromHtml(rawHtml);

      if (manifests.length) {
        const htmlSubtitles = [...html.matchAll(subtitlePattern)]
          .map((match) => cleanCandidateUrl(match[0]))
          .filter((url) => isSafeHttpsUrl(url) && !isStoryboardSubtitleUrl(url))
          .map((url) => Object.freeze({ url, language: "", label: "" }));

        const subtitles = [...propsResult.subtitles, ...htmlSubtitles]
          .filter(
            (track, index, all) =>
              all.findIndex((other) => other.url === track.url) === index,
          )
          .slice(0, 10);

        return Object.freeze({
          stream: Object.freeze({
            url: "",
            mediaUrl: manifests[0],
            subtitles: Object.freeze(subtitles),
            linkedTitle,
            sourceUrl: parsed.href,
            ...(propsResult.documents
              ? { documents: propsResult.documents }
              : {}),
          }),
          iframeUrl: "",
          rateLimited: false,
        });
      }

      const iframeMatch = /<iframe[^>]+src=["'](https:\/\/[^"']+)["']/i.exec(
        html,
      );

      const iframeUrl =
        iframeMatch && scoreLinkedVideoUrl(iframeMatch[1], parsed.href) >= 32
          ? cleanCandidateUrl(iframeMatch[1])
          : "";

      if (
        !iframeUrl &&
        propsResult.documents &&
        !hasHtmlVideoPlayerMarker(html)
      ) {
        return Object.freeze({
          stream: Object.freeze({
            url: "",
            mediaUrl: "",
            subtitles: Object.freeze([]),
            linkedTitle,
            sourceUrl: parsed.href,
            documents: propsResult.documents,
          }),
          iframeUrl: "",
          rateLimited: false,
        });
      }

      return Object.freeze({ stream: null, iframeUrl, rateLimited: false });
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

    const linkedTopicRoute = sidebarRoutePath.exec(parsed.pathname);

    if (linkedTopicRoute) {
      const viaApi = await resolveLinkedTopicViaApi(parsed, linkedTopicRoute);

      if (viaApi.rateLimited || viaApi.stream) {
        return Object.freeze({
          stream: viaApi.stream,
          iframeUrl: "",
          rateLimited: viaApi.rateLimited,
        });
      }
    }

    return resolveLinkedPageHtml(parsed);
  }

  async function resolveLinkedVideoHeadless(
    candidateUrls: readonly string[],
  ): Promise<LinkedVideoResolution> {
    const candidates = candidateUrls.slice(0, 3);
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
  });
}
