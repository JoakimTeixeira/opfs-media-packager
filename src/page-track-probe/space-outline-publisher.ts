import type { ExternalValue } from "../lib/security/external-values.ts";
import { trackRootFolderName } from "../lib/track/track-plan.ts";
import type {
  CurrentPageOutlineTopic,
  ObservedState,
  SpacePostsState,
  SpaceSectionOutline,
} from "./types.ts";

const LESSON_ID_CAPTURE_INDEX = 3;

interface SpaceOutlinePublisherDependencies {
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
    { readonly title: string; readonly topics: readonly ExternalValue[] }
  >;
  readonly validIdentifierString: (value: ExternalValue) => string;
  readonly firstStringField: (
    value: Readonly<Record<string, ExternalValue>>,
    fields: readonly string[],
  ) => string;
  readonly isObjectRecord: (
    value: ExternalValue,
  ) => value is Readonly<Record<string, ExternalValue>>;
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

  function buildSpaceSectionOutlineTopics(
    slug: string,
    rootFolder: string,
    sections: readonly ExternalValue[],
  ): readonly {
    readonly id: string;
    readonly url: string;
    readonly fileTitle: string;
    readonly folderPath: readonly string[];
  }[] {
    const topics: {
      readonly id: string;
      readonly url: string;
      readonly fileTitle: string;
      readonly folderPath: readonly string[];
    }[] = [];

    const seenIds = new Set<string>();
    const sectionCounter = { number: 0 };

    for (const rawSection of sections) {
      const section = isObjectRecord(rawSection) ? rawSection : null;
      const sectionId = validIdentifierString(section?.id);
      const rawTopics = section?.lessons;

      if (!section || !sectionId || !Array.isArray(rawTopics)) {
        continue;
      }

      sectionCounter.number += 1;

      const sectionTitle =
        firstStringField(section, ["name", "title"]) ||
        `Section ${sectionCounter.number}`;

      const topicCounter = { number: 0 };

      for (const rawTopic of rawTopics) {
        const topic = isObjectRecord(rawTopic) ? rawTopic : null;
        const topicId = validIdentifierString(topic?.id);

        if (!topic || !topicId || seenIds.has(topicId)) {
          continue;
        }

        seenIds.add(topicId);
        topicCounter.number += 1;

        const topicTitle =
          firstStringField(topic, ["name", "title"]) ||
          `Topic ${topicCounter.number}`;

        const topicUrl = new URL(
          `/c/${encodeURIComponent(slug)}/sections/${encodeURIComponent(sectionId)}/lessons/${encodeURIComponent(topicId)}`,
          location.origin,
        ).href;

        topics.push(
          Object.freeze({
            id: topicId,
            url: topicUrl,
            fileTitle: `${sectionCounter.number}.${topicCounter.number} ${topicTitle}`,
            folderPath: Object.freeze([
              rootFolder,
              `${sectionCounter.number}. ${sectionTitle}`,
            ]),
          }),
        );
      }
    }

    return Object.freeze(topics);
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
    topics: readonly ExternalValue[],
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

    if (
      !pageTopic ||
      !route ||
      pageTopic.slug.toLowerCase() !== route[1]?.toLowerCase() ||
      pageTopic.sectionId !== route[2] ||
      pageTopic.topicId !== route[LESSON_ID_CAPTURE_INDEX] ||
      baseOutline.topics.some((topic) => topic.id === pageTopic.topicId)
    ) {
      publishTrackOutlineIfChanged(baseOutline.title, baseOutline.topics);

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
    parsed: ExternalValue,
  ): void {
    const route = sidebarRoutePath.exec(location.pathname);

    if (!route || !resolved || !isObjectRecord(parsed)) {
      return;
    }

    const topicRoute =
      /^\/internal_api\/courses\/(\d+)\/sections\/([^/]+)\/lessons\/([^/]+)\/?$/i.exec(
        resolved.pathname,
      );

    if (
      topicRoute?.[1] !== observedState.spaceId ||
      topicRoute[2] !== route[2] ||
      topicRoute[LESSON_ID_CAPTURE_INDEX] !== route[LESSON_ID_CAPTURE_INDEX]
    ) {
      return;
    }

    const lesson = isObjectRecord(parsed.lesson) ? parsed.lesson : parsed;
    const topicId = validIdentifierString(lesson.id);
    const title = firstStringField(lesson, ["name", "display_title", "title"]);

    if (topicId !== route[LESSON_ID_CAPTURE_INDEX] || !title) {
      return;
    }

    const section = isObjectRecord(lesson.section) ? lesson.section : null;

    currentPageOutlineTopic.current = Object.freeze({
      slug: route[1] || "",
      sectionId: route[2] || "",
      topicId,
      title,
      sectionTitle:
        firstStringField(lesson, ["section_name", "section_title"]) ||
        (section && firstStringField(section, ["name", "title"])) ||
        "",
    });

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
