import type { ExternalValue } from "../lib/security/external-values.ts";
import { isObjectRecord } from "./link-extraction.ts";
import type {
  ObservedState,
  PageMediaResponse,
  ProbeTopicInput,
} from "./types.ts";

interface CachedSpaceOutline {
  readonly title: string;
  readonly topics: readonly ExternalValue[];
}

interface PageRuntimeMessageDependencies {
  readonly observedState: ObservedState;
  readonly cachedSpaceOutlinesBySlug: Map<string, CachedSpaceOutline>;
  readonly currentSpaceSlugFromLocation: () => string;
  readonly publishTrackOutlineIfChanged: (
    title: string,
    topics: readonly ExternalValue[],
  ) => void;
  readonly loadRemainingSpacePostsPages: () => Promise<void>;
  readonly handleBatchProbe: (
    requestId: string,
    items: readonly ProbeTopicInput[],
  ) => Promise<void>;
  readonly fetchMediaFromPage: (
    url: string,
    responseType: "text" | "bytes",
  ) => Promise<PageMediaResponse>;
}

export function installPageRuntimeMessageHandler(
  dependencies: PageRuntimeMessageDependencies,
): void {
  const {
    observedState,
    cachedSpaceOutlinesBySlug,
    currentSpaceSlugFromLocation,
    publishTrackOutlineIfChanged,
    loadRemainingSpacePostsPages,
    handleBatchProbe,
    fetchMediaFromPage,
  } = dependencies;

  window.addEventListener(
    "message",
    async (event: MessageEvent<ExternalValue>) => {
      const request = isObjectRecord(event.data) ? event.data : null;

      if (
        event.source !== globalThis.self ||
        event.origin !== location.origin ||
        request?.source !== "opfs-media-packager"
      ) {
        return;
      }

      if (
        request.type === "probe-track-topics" &&
        typeof request.requestId === "string" &&
        Array.isArray(request.items)
      ) {
        const requestId = request.requestId;
        const items = request.items as readonly ProbeTopicInput[];

        handleBatchProbe(requestId, items).catch(() => {
          window.postMessage(
            {
              source: "opfs-media-packager",
              type: "track-topics-probe-done",
              requestId,
              unresolvedIndices: items.map((item) => item.topicIndex),
              unresolvedLinks: {},
            },
            location.origin,
          );
        });

        return;
      }

      if (request.type === "collect-space-posts-outline") {
        observedState.publishedSpaceOutlineFingerprint = "";
        const slug = currentSpaceSlugFromLocation();
        const cached = slug ? cachedSpaceOutlinesBySlug.get(slug) : null;

        if (cached) {
          publishTrackOutlineIfChanged(cached.title, cached.topics);
        }

        loadRemainingSpacePostsPages().catch(() => {});

        return;
      }

      if (
        request.type !== "fetch-media" ||
        typeof request.requestId !== "string" ||
        typeof request.url !== "string" ||
        (request.responseType !== "text" && request.responseType !== "bytes")
      ) {
        return;
      }

      const response = await fetchMediaFromPage(
        request.url,
        request.responseType,
      );

      window.postMessage(
        {
          source: "opfs-media-packager",
          type: "fetch-media-result",
          requestId: request.requestId,
          response,
        },
        location.origin,
      );
    },
  );
}
