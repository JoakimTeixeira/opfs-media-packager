import { tryParseJson, isObjectRecord } from "./link-extraction.ts";

import type {
  OriginFetchOutcome,
  SpaceMetadata,
  SpacePostsState,
} from "./types.ts";

const MAX_SPACE_POST_PAGES_PER_BATCH = 25;
const MAX_SPACE_POST_RECORDS = 500;
const SPACE_OVERVIEW_PATH_PATTERN = /^\/c\/([^/]+)\/?$/i;

function synthesizedSpacePostsPageUrl(metadata: SpaceMetadata): string | null {
  const pageQueryParameters = new URLSearchParams(location.search);

  if (metadata.postType === "event") {
    const postsPageUrl = new URL(
      `/internal_api/spaces/${encodeURIComponent(metadata.id)}/posts`,
      location.origin,
    );

    if (pageQueryParameters.get("pastEvents") === "true") {
      postsPageUrl.searchParams.set("past_events", "true");
    }

    const sortParameter = pageQueryParameters.get("sort");

    if (sortParameter) {
      postsPageUrl.searchParams.set("sort", sortParameter);
    }

    const topicsParameter = pageQueryParameters.get("topics");

    if (topicsParameter) {
      postsPageUrl.searchParams.set("topics", topicsParameter);
    }

    postsPageUrl.searchParams.set("used_on", "posts");
    postsPageUrl.searchParams.set("include_top_pinned_post", "true");
    postsPageUrl.searchParams.set("page", "1");

    return postsPageUrl.href;
  }

  if (metadata.displayView === "cards") {
    const postsPageUrl = new URL(
      `/internal_api/spaces/${encodeURIComponent(metadata.id)}/posts`,
      location.origin,
    );

    const topicsParameter = pageQueryParameters.get("topics");

    if (topicsParameter) {
      postsPageUrl.searchParams.set("topics", topicsParameter);
    }

    postsPageUrl.searchParams.set("include_top_pinned_post", "true");
    postsPageUrl.searchParams.set("used_on", "cards");
    postsPageUrl.searchParams.set("per_page", "15");
    postsPageUrl.searchParams.set("page", "1");

    return postsPageUrl.href;
  }

  return null;
}

interface SpacePostPaginationDependencies {
  readonly state: SpacePostsState;
  readonly getSpaceMetadata: () => SpaceMetadata | null;
  readonly isRateLimited: () => boolean;
  readonly resetSpacePostsStateIfNeeded: (spaceKey: string) => void;
  readonly ingestSpacePostRecords: (
    records: readonly unknown[],
    spaceSlug: string,
  ) => void;
  readonly publishSpacePostsOutline: () => void;
  readonly fetchOriginResponseWithBackoff: (
    targetUrl: string,
    init: RequestInit,
  ) => Promise<OriginFetchOutcome>;
}

export function createSpacePostPagination({
  state,
  getSpaceMetadata,
  isRateLimited,
  resetSpacePostsStateIfNeeded,
  ingestSpacePostRecords,
  publishSpacePostsOutline,
  fetchOriginResponseWithBackoff,
}: SpacePostPaginationDependencies) {
  function initializeEligibleSpacePosts(
    metadata: SpaceMetadata | null,
    spaceSlug: string,
  ): void {
    if (
      state.listUrlTemplate ||
      metadata?.slug.toLowerCase() !== spaceSlug.toLowerCase()
    ) {
      return;
    }

    const synthesizedUrl = synthesizedSpacePostsPageUrl(metadata);

    if (!synthesizedUrl) {
      return;
    }

    state.eligible = true;
    state.spaceId = metadata.id;
    state.spaceSlug = spaceSlug;
    state.trackTitle = metadata.title || spaceSlug;
    state.listUrlTemplate = synthesizedUrl;
    state.hasNextPage = true;
    state.nextPage = 1;
  }

  async function fetchAndIngestNextSpacePostsPage(
    spaceSlug: string,
  ): Promise<boolean> {
    const nextPageUrl = new URL(state.listUrlTemplate);

    nextPageUrl.searchParams.set("page", String(state.nextPage));

    const outcome = await fetchOriginResponseWithBackoff(nextPageUrl.href, {
      cache: "no-store",
      credentials: state.withCredentials ? "include" : "omit",
      headers: state.headers,
    });

    if (outcome.rateLimited || !outcome.response) {
      return false;
    }

    const parsed = tryParseJson(await outcome.response.text().catch(() => ""));

    if (
      !isObjectRecord(parsed) ||
      !Array.isArray(parsed.records) ||
      !parsed.records.length
    ) {
      state.hasNextPage = false;

      return false;
    }

    ingestSpacePostRecords(parsed.records, spaceSlug);
    state.hasNextPage = parsed.has_next_page === true;
    state.nextPage += 1;
    publishSpacePostsOutline();

    return true;
  }

  async function loadRemainingSpacePostsPages(): Promise<void> {
    if (state.loadingRemaining) {
      return;
    }

    const overviewRoute = SPACE_OVERVIEW_PATH_PATTERN.exec(location.pathname);

    if (!overviewRoute) {
      return;
    }

    resetSpacePostsStateIfNeeded(`${location.pathname}${location.search}`);

    const metadata = getSpaceMetadata();

    initializeEligibleSpacePosts(metadata, overviewRoute[1]);

    if (!state.eligible || !state.hasNextPage || !state.listUrlTemplate) {
      return;
    }

    state.loadingRemaining = true;

    try {
      const pageState = { fetched: 0 };

      while (
        pageState.fetched < MAX_SPACE_POST_PAGES_PER_BATCH &&
        state.hasNextPage &&
        state.recordsByKey.size < MAX_SPACE_POST_RECORDS &&
        !isRateLimited()
      ) {
        const pageLoaded = await fetchAndIngestNextSpacePostsPage(
          overviewRoute[1],
        );

        if (!pageLoaded) {
          break;
        }

        pageState.fetched += 1;
      }
    } finally {
      state.loadingRemaining = false;
    }
  }

  return Object.freeze({
    synthesizedSpacePostsPageUrl,
    loadRemainingSpacePostsPages,
  });
}
