import {
  countTopicCompanionDocuments,
  extractTopicFileAttachments,
  mergeTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { trackRootFolderName } from "../lib/track/track-plan.ts";
import { firstStringField } from "./subtitle-records.ts";
import { isObjectRecord } from "./link-extraction.ts";

import type {
  ObservedState,
  SpaceMetadata,
  SpaceSectionOutline,
} from "./types.ts";

interface SpaceOutlineMetadataDependencies {
  readonly observedState: ObservedState;
  readonly observedSpaceMetadata: { current: SpaceMetadata | null };
  readonly observedSpaceSectionOutline: { current: SpaceSectionOutline | null };
  readonly cachedFileAttachmentsByTopicId: Map<string, TopicCompanionDocuments>;
  readonly cachedTopicDocumentsByTopicId: Map<string, TopicCompanionDocuments>;
  readonly validIdentifierString: (rawValue: unknown) => string;
  readonly buildSpaceSectionOutlineTopics: (
    spaceSlug: string,
    rootFolder: string,
    sections: readonly unknown[],
  ) => SpaceSectionOutline["topics"];
  readonly publishSpaceSectionOutline: () => void;
  readonly observeCurrentPageOutlineTopic: (
    resolved: URL | null,
    parsed: unknown,
  ) => void;
  readonly observeSpacePostsList: (
    resolved: URL,
    parsed: unknown,
    headers: Readonly<Record<string, string>>,
    withCredentials: boolean,
  ) => void;
  readonly emitPageTopicDocuments: (documents: TopicCompanionDocuments) => void;
}

export function createSpaceOutlineMetadataObserver({
  observedState,
  observedSpaceMetadata,
  observedSpaceSectionOutline,
  cachedFileAttachmentsByTopicId,
  cachedTopicDocumentsByTopicId,
  validIdentifierString,
  buildSpaceSectionOutlineTopics,
  publishSpaceSectionOutline,
  observeCurrentPageOutlineTopic,
  observeSpacePostsList,
  emitPageTopicDocuments,
}: SpaceOutlineMetadataDependencies) {
  const sidebarRoutePath =
    /^\/c\/([^/]+)\/sections\/([^/]+)\/lessons\/([^/]+)/i;

  const spaceOverviewPath = /^\/c\/([^/]+)\/?$/i;
  const spacePostRoutePath = /^\/c\/([^/]+)\/(?!sections\/?$)([^/]+)\/?$/i;

  function maybePublishSpaceOutline(parsed: unknown): void {
    if (!isObjectRecord(parsed)) {
      return;
    }

    const route =
      sidebarRoutePath.exec(location.pathname) ||
      spaceOverviewPath.exec(location.pathname) ||
      spacePostRoutePath.exec(location.pathname);

    const spaceSlug = firstStringField(parsed, ["slug"]);

    if (!spaceSlug || spaceSlug.toLowerCase() !== route?.[1].toLowerCase()) {
      return;
    }

    const spaceId = validIdentifierString(parsed.id);

    if (spaceId) {
      observedState.spaceId = spaceId;

      observedSpaceMetadata.current = Object.freeze({
        id: spaceId,
        slug: spaceSlug,
        title: firstStringField(parsed, ["name", "title"]) || spaceSlug,
        postType: firstStringField(parsed, ["post_type"]).toLowerCase(),
        displayView: firstStringField(parsed, ["display_view"]).toLowerCase(),
      });
    }

    if (!Array.isArray(parsed.course_sections)) {
      return;
    }

    const trackTitle = firstStringField(parsed, ["name", "title"]) || spaceSlug;

    const rootFolder = trackRootFolderName(trackTitle, location.href);

    const topics = buildSpaceSectionOutlineTopics(
      route[1],
      rootFolder,
      parsed.course_sections,
    );

    observedSpaceSectionOutline.current = Object.freeze({
      title: trackTitle,
      sectionIds: Object.freeze(
        parsed.course_sections.flatMap((rawSection) => {
          const section = isObjectRecord(rawSection) ? rawSection : null;
          const sectionId = validIdentifierString(section?.id);

          if (
            !section ||
            !sectionId ||
            firstStringField(section, ["status"]).toLowerCase() === "draft"
          ) {
            return [];
          }

          return [sectionId];
        }),
      ),
      topics,
    });

    publishSpaceSectionOutline();
  }

  function observeSpaceAndFilesMetadata(
    resolved: URL | null,
    parsed: unknown,
    currentTopicId: string,
    headers: Readonly<Record<string, string>>,
    withCredentials: boolean,
  ): void {
    maybePublishSpaceOutline(parsed);
    observeCurrentPageOutlineTopic(resolved, parsed);

    if (!resolved) {
      return;
    }

    observeSpacePostsList(resolved, parsed, headers, withCredentials);

    const trackSpaceMatch = /\/internal_api\/courses\/(\d+)\//i.exec(
      resolved.pathname,
    );

    if (trackSpaceMatch) {
      observedState.spaceId = trackSpaceMatch[1];
    }

    const filesMatch =
      /\/internal_api\/courses\/(\d+)\/lessons\/(\d+)\/files\b/i.exec(
        resolved.pathname,
      );

    if (!filesMatch) {
      return;
    }

    const fileTopicId = filesMatch[2];
    const extracted = extractTopicFileAttachments(parsed, location.href);

    if (!countTopicCompanionDocuments(extracted)) {
      return;
    }

    const mergedFiles = mergeTopicCompanionDocuments(
      cachedFileAttachmentsByTopicId.get(fileTopicId),
      extracted,
    );

    if (!mergedFiles) {
      return;
    }

    cachedFileAttachmentsByTopicId.set(fileTopicId, mergedFiles);

    if (fileTopicId !== currentTopicId) {
      return;
    }

    const combined = mergeTopicCompanionDocuments(
      cachedTopicDocumentsByTopicId.get(currentTopicId),
      mergedFiles,
    );

    if (combined) {
      emitPageTopicDocuments(combined);
    }
  }

  return Object.freeze({ observeSpaceAndFilesMetadata });
}
