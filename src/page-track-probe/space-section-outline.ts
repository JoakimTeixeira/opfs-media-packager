export interface SpaceSectionTopicOutline {
  readonly id: string;
  readonly url: string;
  readonly fileTitle: string;
  readonly folderPath: readonly string[];
}

export interface SpaceSectionOutlineDependencies {
  readonly validIdentifierString: (value: unknown) => string;
  readonly firstStringField: (
    value: Readonly<Record<string, unknown>>,
    fields: readonly string[],
  ) => string;
  readonly isObjectRecord: (
    value: unknown,
  ) => value is Readonly<Record<string, unknown>>;
}

interface BuildSpaceSectionTopicEntriesOptions {
  readonly slug: string;
  readonly rootFolder: string;
  readonly sectionId: string;
  readonly sectionTitle: string;
  readonly sectionNumber: number;
  readonly rawTopics: readonly unknown[];
  readonly seenIds: Set<string>;
  readonly dependencies: SpaceSectionOutlineDependencies;
}

function isDraftRecord(
  record: Readonly<Record<string, unknown>>,
  firstStringField: SpaceSectionOutlineDependencies["firstStringField"],
): boolean {
  return firstStringField(record, ["status"]).toLowerCase() === "draft";
}

function buildSpaceSectionTopicEntries({
  slug,
  rootFolder,
  sectionId,
  sectionTitle,
  sectionNumber,
  rawTopics,
  seenIds,
  dependencies,
}: BuildSpaceSectionTopicEntriesOptions): SpaceSectionTopicOutline[] {
  const topics: SpaceSectionTopicOutline[] = [];

  const topicCounter = { number: 0 };

  for (const rawTopic of rawTopics) {
    const topic = dependencies.isObjectRecord(rawTopic) ? rawTopic : null;
    const topicId = dependencies.validIdentifierString(topic?.id);

    if (
      !topic ||
      !topicId ||
      seenIds.has(topicId) ||
      isDraftRecord(topic, dependencies.firstStringField)
    ) {
      continue;
    }

    seenIds.add(topicId);
    topicCounter.number += 1;

    const topicTitle =
      dependencies.firstStringField(topic, ["name", "title"]) ||
      `Topic ${topicCounter.number}`;

    const topicUrl = new URL(
      `/c/${encodeURIComponent(slug)}/sections/${encodeURIComponent(sectionId)}/lessons/${encodeURIComponent(topicId)}`,
      location.origin,
    ).href;

    topics.push(
      Object.freeze({
        id: topicId,
        url: topicUrl,
        fileTitle: `${sectionNumber}.${topicCounter.number} ${topicTitle}`,
        folderPath: Object.freeze([
          rootFolder,
          `${sectionNumber}. ${sectionTitle}`,
        ]),
      }),
    );
  }

  return topics;
}

export function buildSpaceSectionOutlineTopics(
  slug: string,
  rootFolder: string,
  sections: readonly unknown[],
  dependencies: SpaceSectionOutlineDependencies,
): readonly SpaceSectionTopicOutline[] {
  const topics: SpaceSectionTopicOutline[] = [];
  const seenIds = new Set<string>();

  const sectionCounter = { number: 0 };

  for (const rawSection of sections) {
    const section = dependencies.isObjectRecord(rawSection) ? rawSection : null;
    const sectionId = dependencies.validIdentifierString(section?.id);
    const rawTopics = section?.lessons;

    if (
      !section ||
      !sectionId ||
      !Array.isArray(rawTopics) ||
      isDraftRecord(section, dependencies.firstStringField)
    ) {
      continue;
    }

    sectionCounter.number += 1;

    const sectionTitle =
      dependencies.firstStringField(section, ["name", "title"]) ||
      `Section ${sectionCounter.number}`;

    topics.push(
      ...buildSpaceSectionTopicEntries({
        slug,
        rootFolder,
        sectionId,
        sectionTitle,
        sectionNumber: sectionCounter.number,
        rawTopics,
        seenIds,
        dependencies,
      }),
    );
  }

  return Object.freeze(topics);
}
