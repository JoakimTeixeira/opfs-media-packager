import { extractFeaturedMediaEmbed } from "../lib/materials/topic-assets.ts";
import { extractMediaFromJson } from "./media-extraction.ts";
import { firstStringField } from "./subtitle-records.ts";
import { isObjectRecord } from "./link-extraction.ts";

import type { ObservedState, SpaceMetadata, SpacePostsState } from "./types.ts";

interface SpacePostRecordsDependencies {
  readonly state: SpacePostsState;
  readonly observedState: ObservedState;
  readonly getSpaceMetadata: () => SpaceMetadata | null;
  readonly validIdentifierString: (rawValue: unknown) => string;
  readonly resolveSpacePostPayload: (
    cacheKeys: readonly string[],
    payload: unknown,
    topicTitle: string,
    fallbackPageUrl: string,
    includeEmptyResult: boolean,
  ) => void;
  readonly publishSpacePostsOutline: () => void;
}

interface SpacePostsListResponse {
  readonly spaceId: string;
  readonly records: readonly unknown[];
  readonly record: Record<string, unknown>;
}

const SPACE_POSTS_LIST_PATH_PATTERN =
  /^\/internal_api\/spaces\/(\d+)\/posts\/?$/i;

function spacePostsListResponse(
  resolved: URL,
  parsed: unknown,
): SpacePostsListResponse | null {
  const postsListMatch = SPACE_POSTS_LIST_PATH_PATTERN.exec(resolved.pathname);

  if (
    !postsListMatch ||
    !isObjectRecord(parsed) ||
    !Array.isArray(parsed.records)
  ) {
    return null;
  }

  if (
    resolved.searchParams.get("only_pinned") === "true" ||
    resolved.searchParams.get("used_on") === "pinned_post_sidebar"
  ) {
    return null;
  }

  return {
    spaceId: postsListMatch[1],
    records: parsed.records,
    record: parsed,
  };
}

export function createSpacePostRecords({
  state,
  observedState,
  getSpaceMetadata,
  validIdentifierString,
  resolveSpacePostPayload,
  publishSpacePostsOutline,
}: SpacePostRecordsDependencies) {
  const spaceOverviewPath = /^\/c\/([^/]+)\/?$/i;

  function resetSpacePostsStateIfNeeded(spaceKey: string): void {
    if (state.spaceKey === spaceKey) {
      return;
    }

    state.spaceKey = spaceKey;
    state.spaceId = "";
    state.spaceSlug = "";
    state.trackTitle = "";
    state.listUrlTemplate = "";
    state.headers = Object.freeze({});
    state.withCredentials = true;
    state.nextPage = 1;
    state.hasNextPage = false;
    state.loadingRemaining = false;
    state.eligible = false;
    state.recordsByKey.clear();
  }

  function ingestSpacePostRecords(
    records: readonly unknown[],
    spaceSlug: string,
  ): void {
    for (const rawRecord of records) {
      if (!isObjectRecord(rawRecord)) {
        continue;
      }

      const postSlug = firstStringField(rawRecord, ["slug"]);

      if (!postSlug) {
        continue;
      }

      const postId = validIdentifierString(rawRecord.id);

      const postTitle =
        firstStringField(rawRecord, ["name", "display_title", "title"]) ||
        postSlug;

      const postUrl = new URL(
        `/c/${encodeURIComponent(spaceSlug)}/${encodeURIComponent(postSlug)}`,
        location.origin,
      ).href;

      const slugKey = postSlug.toLowerCase();

      if (!state.recordsByKey.has(slugKey)) {
        state.recordsByKey.set(
          slugKey,
          Object.freeze({
            id: postId,
            slug: postSlug,
            title: postTitle,
            url: postUrl,
          }),
        );
      }

      const inlineHasMedia = Boolean(
        extractMediaFromJson(rawRecord).mediaUrl ||
        extractFeaturedMediaEmbed(rawRecord, postUrl),
      );

      if (inlineHasMedia) {
        resolveSpacePostPayload(
          [postId, `post:${slugKey}`],
          rawRecord,
          postTitle,
          postUrl,
          false,
        );
      }
    }
  }

  function isEligibleSpacePostsPayload(
    resolved: URL,
    records: readonly unknown[],
  ): boolean {
    if (state.eligible) {
      return true;
    }

    const currentQuery = new URLSearchParams(location.search);

    const isEventSpace =
      getSpaceMetadata()?.postType === "event" ||
      resolved.searchParams.get("past_events") === "true" ||
      currentQuery.get("pastEvents") === "true" ||
      records.some(
        (entry) =>
          isObjectRecord(entry) &&
          firstStringField(entry, ["type"]).toLowerCase() === "posts::event",
      );

    if (isEventSpace) {
      return true;
    }

    const isCardSpace =
      getSpaceMetadata()?.displayView === "cards" ||
      resolved.searchParams.get("used_on")?.toLowerCase() === "cards";

    if (isCardSpace) {
      return true;
    }

    return records.some(
      (entry) =>
        isObjectRecord(entry) &&
        Boolean(
          extractMediaFromJson(entry).mediaUrl ||
          extractFeaturedMediaEmbed(entry, location.href),
        ),
    );
  }

  function observeSpacePostsList(
    resolved: URL,
    parsed: unknown,
    headers: Readonly<Record<string, string>>,
    withCredentials: boolean,
  ): void {
    const listResponse = spacePostsListResponse(resolved, parsed);

    if (!listResponse) {
      return;
    }

    const { spaceId: listSpaceId, records, record } = listResponse;

    const overviewRoute = spaceOverviewPath.exec(location.pathname);

    if (!overviewRoute) {
      return;
    }

    const metadata = getSpaceMetadata();

    if (
      metadata?.slug.toLowerCase() === overviewRoute[1].toLowerCase() &&
      metadata.id !== listSpaceId
    ) {
      return;
    }

    observedState.spaceId = listSpaceId;
    resetSpacePostsStateIfNeeded(`${location.pathname}${location.search}`);

    if (!isEligibleSpacePostsPayload(resolved, records)) {
      return;
    }

    state.eligible = true;
    state.spaceId = listSpaceId;
    state.spaceSlug = overviewRoute[1];

    state.trackTitle =
      getSpaceMetadata()?.title || state.trackTitle || overviewRoute[1];

    state.listUrlTemplate = resolved.href;
    state.headers = Object.freeze({ ...headers });
    state.withCredentials = withCredentials;

    ingestSpacePostRecords(records, overviewRoute[1]);

    const currentPage = Number(record.page) || 1;

    state.hasNextPage = record.has_next_page === true;

    state.nextPage = Math.max(state.nextPage, currentPage + 1);

    publishSpacePostsOutline();
  }

  return Object.freeze({
    resetSpacePostsStateIfNeeded,
    ingestSpacePostRecords,
    isEligibleSpacePostsPayload,
    observeSpacePostsList,
  });
}
