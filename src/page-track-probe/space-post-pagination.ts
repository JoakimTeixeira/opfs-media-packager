import { tryParseJson, isObjectRecord } from "./link-extraction.ts";
import type { ExternalValue } from "../lib/security/external-values.ts";
import type {
  OriginFetchOutcome,
  SpaceMetadata,
  SpacePostsState,
} from "./types.ts";

interface SpacePostPaginationDependencies {
  readonly state: SpacePostsState;
  readonly getSpaceMetadata: () => SpaceMetadata | null;
  readonly isRateLimited: () => boolean;
  readonly resetSpacePostsStateIfNeeded: (spaceKey: string) => void;
  readonly ingestSpacePostRecords: (
    records: readonly ExternalValue[],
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
  const spaceOverviewPath = /^\/c\/([^/]+)\/?$/i;

  function synthesizedSpacePostsPageUrl(
    metadata: SpaceMetadata,
  ): string | null {
    const currentQuery = new URLSearchParams(location.search);

    if (metadata.postType === "event") {
      const target = new URL(
        `/internal_api/spaces/${encodeURIComponent(metadata.id)}/posts`,
        location.origin,
      );

      if (currentQuery.get("pastEvents") === "true") {
        target.searchParams.set("past_events", "true");
      }

      const sortParam = currentQuery.get("sort");

      if (sortParam) {
        target.searchParams.set("sort", sortParam);
      }

      const topicsParam = currentQuery.get("topics");

      if (topicsParam) {
        target.searchParams.set("topics", topicsParam);
      }

      target.searchParams.set("used_on", "posts");
      target.searchParams.set("include_top_pinned_post", "true");
      target.searchParams.set("page", "1");

      return target.href;
    }

    if (metadata.displayView === "cards") {
      const target = new URL(
        `/internal_api/spaces/${encodeURIComponent(metadata.id)}/posts`,
        location.origin,
      );

      const topicsParam = currentQuery.get("topics");

      if (topicsParam) {
        target.searchParams.set("topics", topicsParam);
      }

      target.searchParams.set("include_top_pinned_post", "true");
      target.searchParams.set("used_on", "cards");
      target.searchParams.set("per_page", "15");
      target.searchParams.set("page", "1");

      return target.href;
    }

    return null;
  }

  async function loadRemainingSpacePostsPages(): Promise<void> {
    if (state.loadingRemaining) {
      return;
    }

    const overviewRoute = spaceOverviewPath.exec(location.pathname);

    if (!overviewRoute) {
      return;
    }

    resetSpacePostsStateIfNeeded(`${location.pathname}${location.search}`);

    const metadata = getSpaceMetadata();

    if (
      !state.listUrlTemplate &&
      metadata?.slug.toLowerCase() === overviewRoute[1].toLowerCase()
    ) {
      const synthesizedUrl = synthesizedSpacePostsPageUrl(metadata);

      if (synthesizedUrl) {
        state.eligible = true;
        state.spaceId = metadata.id;
        state.spaceSlug = overviewRoute[1];
        state.trackTitle = metadata.title || overviewRoute[1];
        state.listUrlTemplate = synthesizedUrl;
        state.hasNextPage = true;
        state.nextPage = 1;
      }
    }

    if (!state.eligible || !state.hasNextPage || !state.listUrlTemplate) {
      return;
    }

    state.loadingRemaining = true;

    try {
      const pageState = { fetched: 0 };

      while (
        pageState.fetched < 25 &&
        state.hasNextPage &&
        state.recordsByKey.size < 500 &&
        !isRateLimited()
      ) {
        const nextUrl = new URL(state.listUrlTemplate);

        nextUrl.searchParams.set("page", String(state.nextPage));

        const outcome = await fetchOriginResponseWithBackoff(nextUrl.href, {
          cache: "no-store",
          credentials: state.withCredentials ? "include" : "omit",
          headers: state.headers,
        });

        if (outcome.rateLimited || !outcome.response) {
          break;
        }

        const parsed = tryParseJson(
          await outcome.response.text().catch(() => ""),
        );

        if (
          !isObjectRecord(parsed) ||
          !Array.isArray(parsed.records) ||
          !parsed.records.length
        ) {
          state.hasNextPage = false;
          break;
        }

        ingestSpacePostRecords(parsed.records, overviewRoute[1]);
        state.hasNextPage = parsed.has_next_page === true;
        state.nextPage += 1;
        pageState.fetched += 1;
        publishSpacePostsOutline();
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
