import type { ExternalRecord } from "../lib/security/external-values.ts";
import { isObjectRecord } from "./link-extraction.ts";
import type {
  ObservedState,
  PageMediaResponse,
  ProbeTopicInput,
} from "./types.ts";

const PROBE_MESSAGE_SOURCE = "opfs-media-packager";

interface PageMediaFetchRequest {
  readonly requestId: string;
  readonly url: string;
  readonly responseType: "text" | "bytes";
}

interface CachedSpaceOutline {
  readonly title: string;
  readonly topics: readonly unknown[];
}

interface PageRuntimeMessageDependencies {
  readonly observedState: ObservedState;
  readonly cachedSpaceOutlinesBySlug: Map<string, CachedSpaceOutline>;
  readonly currentSpaceSlugFromLocation: () => string;
  readonly publishTrackOutlineIfChanged: (
    title: string,
    topics: readonly unknown[],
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

function trustedProbeWindowMessage(
  event: MessageEvent<unknown>,
): ExternalRecord | null {
  const request = isObjectRecord(event.data) ? event.data : null;

  if (
    event.source !== globalThis.self ||
    request?.source !== PROBE_MESSAGE_SOURCE
  ) {
    return null;
  }

  return request;
}

function handleBatchProbeRequest(
  request: ExternalRecord,
  dependencies: PageRuntimeMessageDependencies,
): boolean {
  if (
    request.type !== "probe-track-topics" ||
    typeof request.requestId !== "string" ||
    !Array.isArray(request.items)
  ) {
    return false;
  }

  const requestId = request.requestId;
  const items = request.items as readonly ProbeTopicInput[];

  dependencies.handleBatchProbe(requestId, items).catch(() => {
    window.postMessage(
      {
        source: PROBE_MESSAGE_SOURCE,
        type: "track-topics-probe-done",
        requestId,
        unresolvedIndices: items.map((item) => item.topicIndex),
        unresolvedLinks: {},
      },
      location.origin,
    );
  });

  return true;
}

function handleSpacePostsOutlineRequest(
  request: ExternalRecord,
  dependencies: PageRuntimeMessageDependencies,
): boolean {
  if (request.type !== "collect-space-posts-outline") {
    return false;
  }

  dependencies.observedState.publishedSpaceOutlineFingerprint = "";
  const slug = dependencies.currentSpaceSlugFromLocation();
  const cached = slug ? dependencies.cachedSpaceOutlinesBySlug.get(slug) : null;

  if (cached) {
    dependencies.publishTrackOutlineIfChanged(cached.title, cached.topics);
  }

  dependencies.loadRemainingSpacePostsPages().catch(() => {});

  return true;
}

function pageMediaFetchRequest(
  request: ExternalRecord,
): PageMediaFetchRequest | null {
  const { requestId, url, responseType } = request;
  const hasValidRequestId = typeof requestId === "string";
  const hasValidUrl = typeof url === "string";

  const hasSupportedResponseType =
    responseType === "text" || responseType === "bytes";

  if (
    request.type !== "fetch-media" ||
    !hasValidRequestId ||
    !hasValidUrl ||
    !hasSupportedResponseType
  ) {
    return null;
  }

  return {
    requestId,
    url,
    responseType,
  };
}

async function postPageMediaFetchResult(
  request: PageMediaFetchRequest,
  fetchMediaFromPage: PageRuntimeMessageDependencies["fetchMediaFromPage"],
): Promise<void> {
  const response = await fetchMediaFromPage(request.url, request.responseType);

  window.postMessage(
    {
      source: PROBE_MESSAGE_SOURCE,
      type: "fetch-media-result",
      requestId: request.requestId,
      response,
    },
    location.origin,
  );
}

export function installPageRuntimeMessageHandler(
  dependencies: PageRuntimeMessageDependencies,
): void {
  window.addEventListener("message", async (event: MessageEvent<unknown>) => {
    if (event.origin !== location.origin) {
      return;
    }

    const request = trustedProbeWindowMessage(event);

    if (!request) {
      return;
    }

    if (
      handleBatchProbeRequest(request, dependencies) ||
      handleSpacePostsOutlineRequest(request, dependencies)
    ) {
      return;
    }

    const mediaRequest = pageMediaFetchRequest(request);

    if (!mediaRequest) {
      return;
    }

    await postPageMediaFetchResult(
      mediaRequest,
      dependencies.fetchMediaFromPage,
    );
  });
}
