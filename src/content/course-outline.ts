import type {
  TrackOutline,
  UsableTrackTopic as TrackOutlineTopic,
} from "../lib/track/track-plan.ts";

interface TrackOutlineDependencies {
  readonly cleanText: (value: string) => string;
  readonly chapterTitle: (element: Element) => string;
  readonly fallbackSectionTitle: (element: Element) => string;
  readonly outlineTopic: (
    element: Element,
    currentUrl: URL,
    title: string,
    folderPath: readonly string[],
  ) => TrackOutlineTopic | null;
  readonly topicTitle: (element: Element) => string;
  readonly trackRootFolderName: (title: string, pageUrl: string) => string;
}

export function createTrackOutline(
  dependencies: TrackOutlineDependencies,
): TrackOutline | null {
  if (!/\/courses\//i.test(location.pathname)) {
    return null;
  }

  const currentUrl = new URL(location.href);

  const rootName = dependencies.cleanText(
    document.title.split("|").at(-1) || "Track",
  );

  const rootFolder = dependencies.trackRootFolderName(rootName, location.href);

  const chapterTopics = [
    ...document.querySelectorAll('[id^="chapter-"]'),
  ].flatMap((chapter, chapterIndex) => {
    const section = dependencies.chapterTitle(chapter);

    return [...chapter.querySelectorAll('[id^="list-content-"]')]
      .map((item, topicIndex) =>
        dependencies.outlineTopic(
          item,
          currentUrl,
          `${chapterIndex + 1}.${topicIndex + 1} ${dependencies.topicTitle(item)}`,
          [rootFolder, `${chapterIndex + 1}. ${section}`],
        ),
      )
      .filter((item): item is TrackOutlineTopic => item !== null);
  });

  const topics = chapterTopics.length
    ? chapterTopics
    : fallbackTrackTopics(dependencies, currentUrl, rootFolder);

  const unique = topics.filter(
    (item, index, all) =>
      all.findIndex((other) => other.id === item.id) === index,
  );

  return unique.length ? { title: rootName, topics: unique } : null;
}

function fallbackTrackTopics(
  dependencies: TrackOutlineDependencies,
  currentUrl: URL,
  rootFolder: string,
): TrackOutlineTopic[] {
  const sectionNumbers = new Map<string, number>();
  const topicNumbers = new Map<string, number>();

  return [...document.querySelectorAll('[id^="list-content-"]')]
    .map((item) => {
      const section = dependencies.fallbackSectionTitle(item);

      const sectionNumber =
        sectionNumbers.get(section) || sectionNumbers.size + 1;

      sectionNumbers.set(section, sectionNumber);
      const topicNumber = (topicNumbers.get(section) || 0) + 1;

      topicNumbers.set(section, topicNumber);

      return dependencies.outlineTopic(
        item,
        currentUrl,
        `${sectionNumber}.${topicNumber} ${dependencies.topicTitle(item)}`,
        [rootFolder, `${sectionNumber}. ${section}`],
      );
    })
    .filter((item): item is TrackOutlineTopic => item !== null);
}
