import type { TopicStackEntry } from "./types.ts";

const itemMarkerKeys = Object.freeze([
  "section_id",
  "sectionId",
  "course_section_id",
  "capitulo_id",
  "lesson_type",
  "lessonType",
  "tipo",
  "is_completed",
  "completed",
  "status",
  "featured_media",
  "duration",
  "video",
]);

export function validIdentifierString(rawValue: unknown): string {
  if (typeof rawValue === "number") {
    return String(rawValue);
  }

  if (typeof rawValue === "string" && /^[a-z0-9-]{1,64}$/i.test(rawValue)) {
    return rawValue;
  }

  return "";
}

export function inheritedTopicSectionId(
  record: Record<string, unknown>,
  inheritedSectionId: string,
): string {
  const sectionIdentifier = [
    record.section_id,
    record.sectionId,
    record.track_section_id,
    record.capitulo_id,
  ].find((candidate) => candidate !== null && candidate !== undefined);

  return validIdentifierString(sectionIdentifier) || inheritedSectionId;
}

export function nestedTopicRecords(record: Record<string, unknown>): unknown {
  const nestedTopicFields = [
    "lessons",
    "course_lessons",
    "conteudos",
    "aulas",
    "items",
  ] as const;

  for (const field of nestedTopicFields) {
    const nestedTopics = record[field];

    if (nestedTopics !== null && nestedTopics !== undefined) {
      return nestedTopics;
    }
  }

  return undefined;
}

export function queueNestedTopicRecords(
  nestedTopics: unknown,
  id: string,
  rawTitle: string,
  inheritedSectionTitle: string,
  pendingTopicRecords: TopicStackEntry[],
): void {
  if (!Array.isArray(nestedTopics) || !id) {
    return;
  }

  const childSectionTitle = rawTitle || inheritedSectionTitle;

  for (const child of nestedTopics) {
    pendingTopicRecords.push({
      node: child,
      sectionId: id,
      sectionTitle: childSectionTitle,
    });
  }
}

export function hasTopicRecordMarker(
  inheritedSectionId: string,
  record: Record<string, unknown>,
): boolean {
  return (
    Boolean(inheritedSectionId) ||
    itemMarkerKeys.some((marker) => marker in record)
  );
}

export function queueNestedRecordValues(
  record: Record<string, unknown>,
  inheritedSectionId: string,
  inheritedSectionTitle: string,
  pendingTopicRecords: TopicStackEntry[],
): void {
  for (const [key, value] of Object.entries(record)) {
    if (
      value &&
      typeof value === "object" &&
      !["lessons", "course_lessons", "items"].includes(key)
    ) {
      pendingTopicRecords.push({
        node: value,
        sectionId: inheritedSectionId,
        sectionTitle: inheritedSectionTitle,
      });
    }
  }
}
