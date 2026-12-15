import { tryParseUrl } from "./link-extraction.ts";
import type {
  GenericTopicTemplate,
  KnownTopicEntry,
  ObservedState,
  ProbeTopicInput,
} from "./types.ts";

const LESSON_ID_CAPTURE_INDEX = 3;

interface TopicRouteDependencies {
  readonly observedState: ObservedState;
  readonly lookupKnownTopic: (
    title: string,
    sectionTitle?: string,
  ) => KnownTopicEntry | undefined;
}

export function createTopicRouteResolver({
  observedState,
  lookupKnownTopic,
}: TopicRouteDependencies) {
  const sidebarRoutePath =
    /^\/c\/([^/]+)\/sections\/([^/]+)\/lessons\/([^/]+)/i;

  function resolveTopicId(
    item: Pick<ProbeTopicInput, "id" | "title" | "sectionTitle" | "url">,
    currentTopicId: string,
  ): string {
    if (item.id === "current-topic") {
      return currentTopicId;
    }

    if (/^\d+$/.test(item.id)) {
      return item.id;
    }

    const byTitle = lookupKnownTopic(item.title, item.sectionTitle);

    if (byTitle?.id) {
      return byTitle.id;
    }

    const parsedUrl = tryParseUrl(item.url);

    const fromUrl = parsedUrl
      ? sidebarRoutePath.exec(parsedUrl.pathname)
      : null;

    if (fromUrl?.[LESSON_ID_CAPTURE_INDEX] && item.url !== location.href) {
      return fromUrl[LESSON_ID_CAPTURE_INDEX];
    }

    return "";
  }

  function resolveCandidatePageUrl(
    item: Pick<ProbeTopicInput, "url">,
    route: RegExpExecArray | null,
    topicId: string,
    sectionId: string,
  ): string {
    if (item.url && item.url !== location.href) {
      const parsed = tryParseUrl(item.url);

      return parsed?.origin === location.origin ? parsed.href : "";
    }

    if (!route || !topicId || !sectionId) {
      return "";
    }

    return new URL(
      `/c/${route[1]}/sections/${encodeURIComponent(sectionId)}/lessons/${encodeURIComponent(topicId)}`,
      location.origin,
    ).href;
  }

  function effectiveGenericTopicTemplate(
    topicId: string,
    sectionId: string,
  ): GenericTopicTemplate | null {
    if (observedState.genericTopicTemplate) {
      return observedState.genericTopicTemplate;
    }

    if (
      !observedState.spaceId ||
      !/^\d+$/.test(sectionId) ||
      !/^\d+$/.test(topicId)
    ) {
      return null;
    }

    return Object.freeze({
      url: new URL(
        `/internal_api/courses/${encodeURIComponent(observedState.spaceId)}/sections/${encodeURIComponent(sectionId)}/lessons/${encodeURIComponent(topicId)}`,
        location.origin,
      ).href,
      topicId,
      sectionId,
      headers: Object.freeze({}),
      withCredentials: true,
    });
  }

  return Object.freeze({
    resolveTopicId,
    resolveCandidatePageUrl,
    effectiveGenericTopicTemplate,
  });
}
