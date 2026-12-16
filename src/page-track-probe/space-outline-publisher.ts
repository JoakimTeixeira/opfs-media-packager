import { trackRootFolderName } from "../lib/track/track-plan.ts";
import {
  buildSpaceSectionOutlineTopics as buildSectionOutlineTopics,
  type SpaceSectionOutlineDependencies,
  type SpaceSectionTopicOutline,
} from "./space-section-outline.ts";
import type {
  CurrentPageOutlineTopic,
  ObservedState,
  SpacePostsState,
  SpaceSectionOutline,
} from "./types.ts";

const LESSON_ID_CAPTURE_INDEX = 3;

interface SpaceOutlinePublisherDependencies extends SpaceSectionOutlineDependencies {
  readonly observedState: ObservedState;
  readonly observedSpaceSectionOutline: {
    current: SpaceSectionOutline | null;
  };
  readonly currentPageOutlineTopic: {
    current: CurrentPageOutlineTopic | null;
  };
  readonly spacePostsState: SpacePostsState;
  readonly cachedSpaceOutlinesBySlug: Map<
    string,
    { readonly title: string; readonly topics: readonly unknown[] }
  >;
}

function shouldSkipSpaceSectionTopicAppend(
  pageTopic: CurrentPageOutlineTopic | null,
  route: RegExpExecArray | null,
  outline: SpaceSectionOutline,
): boolean {
  if (!pageTopic || !route) {
    return true;
  }

  if (pageTopic.slug.toLowerCase() !== route[1]?.toLowerCase()) {
    return true;
  }

  if (pageTopic.sectionId !== route[2]) {
    return true;
  }

  if (pageTopic.topicId !== route[LESSON_ID_CAPTURE_INDEX]) {
    return true;
  }

  return outline.topics.some((topic) => topic.id === pageTopic.topicId);
}

function apiRouteMatchesCurrentTopic(
  topicRoute: RegExpExecArray | null,
  pageRoute: RegExpExecArray,
  spaceId: string,
): boolean {
  if (!topicRoute) {
    return false;
  }

  if (topicRoute[1] !== spaceId) {
    return false;
  }

  if (topicRoute[2] !== pageRoute[2]) {
    return false;
  }

  return (
    topicRoute[LESSON_ID_CAPTURE_INDEX] === pageRoute[LESSON_ID_CAPTURE_INDEX]
  );
}

function mapCurrentPageOutlineTopicFromResponse(
  route: RegExpExecArray,
  parsed: Readonly<Record<string, unknown>>,
  validIdentifierString: SpaceOutlinePublisherDependencies["validIdentifierString"],
  firstStringField: SpaceOutlinePublisherDependencies["firstStringField"],
  isObjectRecord: SpaceOutlinePublisherDependencies["isObjectRecord"],
): CurrentPageOutlineTopic | null {
  const lesson = isObjectRecord(parsed.lesson) ? parsed.lesson : parsed;
  const topicId = validIdentifierString(lesson.id);
  const title = firstStringField(lesson, ["name", "display_title", "title"]);

  if (topicId !== route[LESSON_ID_CAPTURE_INDEX] || !title) {
    return null;
  }

  const section = isObjectRecord(lesson.section) ? lesson.section : null;

  const sectionTitle = firstStringField(lesson, [
    "section_name",
    "section_title",
  ]);

  const fallbackSectionTitle = section
    ? firstStringField(section, ["name", "title"])
    : "";

  return Object.freeze({
    slug: route[1] || "",
    sectionId: route[2] || "",
    topicId,
    title,
    sectionTitle: sectionTitle || fallbackSectionTitle,
  });
}

export function createSpaceOutlinePublisher({
  observedState,
  observedSpaceSectionOutline,
  currentPageOutlineTopic,
  spacePostsState,
  cachedSpaceOutlinesBySlug,
  validIdentifierString,
  firstStringField,
  isObjectRecord,
}: SpaceOutlinePublisherDependencies) {
  const sidebarRoutePath =
    /^\/c\/([^/]+)\/sections\/([^/]+)\/lessons\/([^/]+)/i;

  const spaceOverviewPath = /^\/c\/([^/]+)\/?$/i;
  const spacePostRoutePath = /^\/c\/([^/]+)\/(?!sections\/?$)([^/]+)\/?$/i;

  function currentPageOutlineTopicFromResponse(
    resolved: URL | null,
    parsed: unknown,
  ): CurrentPageOutlineTopic | null {
    const route = sidebarRoutePath.exec(location.pathname);

    if (!route || !resolved || !isObjectRecord(parsed)) {
      return null;
    }

    const topicRoute =
      /^\/internal_api\/courses\/(\d+)\/sections\/([^/]+)\/lessons\/([^/]+)\/?$/i.exec(
        resolved.pathname,
      );

    if (
      !apiRouteMatchesCurrentTopic(topicRoute, route, observedState.spaceId)
    ) {
      return null;
    }

    return mapCurrentPageOutlineTopicFromResponse(
      route,
      parsed,
      validIdentifierString,
      firstStringField,
      isObjectRecord,
    );
  }

  function buildSpaceSectionOutlineTopics(
    slug: string,
    rootFolder: string,
    sections: readonly unknown[],
  ): readonly SpaceSectionTopicOutline[] {
    return buildSectionOutlineTopics(slug, rootFolder, sections, {
      validIdentifierString,
      firstStringField,
      isObjectRecord,
    });
  }

  function currentSpaceSlugFromLocation(): string {
    const match =
      spaceOverviewPath.exec(location.pathname) ||
      sidebarRoutePath.exec(location.pathname) ||
      spacePostRoutePath.exec(location.pathname);

    return match?.[1]?.toLowerCase() || "";
  }

  function publishTrackOutlineIfChanged(
    trackTitle: string,
    topics: readonly unknown[],
  ): void {
    if (!topics.length) {
      return;
    }

    const slugKey = currentSpaceSlugFromLocation();

    if (slugKey) {
      cachedSpaceOutlinesBySlug.set(
        slugKey,
        Object.freeze({
          title: trackTitle,
          topics: Object.freeze([...topics]),
        }),
      );
    }

    const outline = Object.freeze({ title: trackTitle, topics });
    const fingerprint = JSON.stringify(outline);

    if (fingerprint === observedState.publishedSpaceOutlineFingerprint) {
      return;
    }

    observedState.publishedSpaceOutlineFingerprint = fingerprint;

    window.postMessage(
      { source: "opfs-media-packager", type: "track-outline", outline },
      location.origin,
    );
  }

  function publishSpaceSectionOutline(): void {
    const baseOutline = observedSpaceSectionOutline.current;

    if (!baseOutline) {
      return;
    }

    const pageTopic = currentPageOutlineTopic.current;
    const route = sidebarRoutePath.exec(location.pathname);

    if (shouldSkipSpaceSectionTopicAppend(pageTopic, route, baseOutline)) {
      publishTrackOutlineIfChanged(baseOutline.title, baseOutline.topics);

      return;
    }

    if (!pageTopic) {
      return;
    }

    const knownSectionIndex = baseOutline.sectionIds.indexOf(
      pageTopic.sectionId,
    );

    const sectionNumber =
      knownSectionIndex < 0
        ? baseOutline.sectionIds.length + 1
        : knownSectionIndex + 1;

    const sectionTopicCount = baseOutline.topics.filter((topic) => {
      const topicRoute = sidebarRoutePath.exec(new URL(topic.url).pathname);

      return topicRoute?.[2] === pageTopic.sectionId;
    }).length;

    const topicNumber = sectionTopicCount + 1;
    const sectionTitle = pageTopic.sectionTitle || `Section ${sectionNumber}`;

    const activeTopic = Object.freeze({
      id: pageTopic.topicId,
      url: location.href,
      fileTitle: `${sectionNumber}.${topicNumber} ${pageTopic.title}`,
      folderPath: Object.freeze([
        baseOutline.topics[0]?.folderPath[0] ||
          trackRootFolderName(baseOutline.title, location.href),
        `${sectionNumber}. ${sectionTitle}`,
      ]),
    });

    publishTrackOutlineIfChanged(baseOutline.title, [
      ...baseOutline.topics,
      activeTopic,
    ]);
  }

  function observeCurrentPageOutlineTopic(
    resolved: URL | null,
    parsed: unknown,
  ): void {
    const pageTopic = currentPageOutlineTopicFromResponse(resolved, parsed);

    if (!pageTopic) {
      return;
    }

    currentPageOutlineTopic.current = pageTopic;

    publishSpaceSectionOutline();
  }

  function publishSpacePostsOutline(): void {
    if (!spacePostsState.recordsByKey.size) {
      return;
    }

    const trackTitle =
      spacePostsState.trackTitle || spacePostsState.spaceSlug || "Track";

    const rootFolder = trackRootFolderName(trackTitle, location.href);

    const topics = [...spacePostsState.recordsByKey.values()].map(
      (entry, index) =>
        Object.freeze({
          id: entry.id || entry.slug,
          url: entry.url,
          fileTitle: `${index + 1}. ${entry.title}`,
          folderPath: Object.freeze([rootFolder]),
        }),
    );

    publishTrackOutlineIfChanged(trackTitle, topics);
  }

  return Object.freeze({
    buildSpaceSectionOutlineTopics,
    currentSpaceSlugFromLocation,
    publishTrackOutlineIfChanged,
    publishSpaceSectionOutline,
    observeCurrentPageOutlineTopic,
    publishSpacePostsOutline,
  });
}
