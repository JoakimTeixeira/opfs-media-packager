import type { PageMediaResponse } from "./types.ts";
import { hlsManifestMetadata } from "../background-media.ts";
import { numericQualityOptions } from "../lib/media/player-adapters.ts";
import type {
  HlsMasterMetadata,
  VideoQualityOption,
} from "../lib/media/hls-master.ts";
import { createMediaRequest } from "../lib/media/media-request.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import { safeMediaUrl, validTabId } from "../lib/security/security.ts";

const HTTP_METHOD_NOT_ALLOWED = 405;
const HTTP_NOT_IMPLEMENTED = 501;
const HTTP_SUCCESS_MINIMUM = 200;
const HTTP_SUCCESS_MAXIMUM_EXCLUSIVE = 300;
const TRACK_PAGE_MANIFEST_FETCH_TIMEOUT_MS = 3500;

interface ManifestInspectorDependencies {
  readonly fetchFromTrackPage: (
    tabId: number,
    url: string,
    responseType: "text" | "bytes",
    timeoutMs?: number,
  ) => Promise<PageMediaResponse>;
}

async function fetchMediaResponse(
  safeUrl: string,
  sourceUrl: string,
  method: "GET" | "HEAD" = "GET",
): Promise<Response | null> {
  const baseInit = createMediaRequest({
    mediaUrl: safeUrl,
    sourcePageUrl: sourceUrl,
  });

  const attempts: readonly RequestInit[] = [
    { ...baseInit, method, redirect: "follow" },
    { cache: "no-store", credentials: "omit", method, redirect: "follow" },
  ];

  for (const init of attempts) {
    try {
      const response = await fetch(safeUrl, init);

      if (response.url && !safeMediaUrl(response.url)) {
        continue;
      }

      if (response.ok) {
        return response;
      }

      if (
        method === "HEAD" &&
        (response.status === HTTP_METHOD_NOT_ALLOWED ||
          response.status === HTTP_NOT_IMPLEMENTED)
      ) {
        return response;
      }
    } catch {
      // Retry with credentials omitted for wildcard-ACAO CDNs.
    }
  }

  return null;
}

export function createManifestInspector(
  dependencies: ManifestInspectorDependencies,
) {
  const { fetchFromTrackPage } = dependencies;

  async function inspectManifest(
    url: string,
    sourceUrl = "",
    sourceTabId: number | null = null,
  ): Promise<HlsMasterMetadata> {
    const safeUrl = safeMediaUrl(url);

    if (!safeUrl) {
      throw new Error("Unsafe manifest URL.");
    }

    const response = await fetchMediaResponse(safeUrl, sourceUrl, "GET");

    if (response) {
      const resolvedUrl =
        (response.url ? safeMediaUrl(response.url) : null) || safeUrl;

      return hlsManifestMetadata(await response.text(), resolvedUrl);
    }

    if (validTabId(sourceTabId) && isTrackPage(sourceUrl)) {
      const pageResponse = await fetchFromTrackPage(
        sourceTabId,
        safeUrl,
        "text",
        TRACK_PAGE_MANIFEST_FETCH_TIMEOUT_MS,
      ).catch(() => null);

      if (
        pageResponse &&
        pageResponse.status >= HTTP_SUCCESS_MINIMUM &&
        pageResponse.status < HTTP_SUCCESS_MAXIMUM_EXCLUSIVE &&
        pageResponse.body
      ) {
        return hlsManifestMetadata(pageResponse.body, safeUrl);
      }
    }

    throw new Error("Manifest request failed.");
  }

  async function probeVariant(
    url: string,
    sourceUrl: string,
  ): Promise<string | null> {
    const safeUrl = safeMediaUrl(url);

    if (!safeUrl) {
      return null;
    }

    const head = await fetchMediaResponse(safeUrl, sourceUrl, "HEAD");

    if (head?.ok) {
      return safeUrl;
    }

    if (
      head &&
      head.status !== HTTP_METHOD_NOT_ALLOWED &&
      head.status !== HTTP_NOT_IMPLEMENTED
    ) {
      return null;
    }

    const response = await fetchMediaResponse(safeUrl, sourceUrl, "GET");

    return response?.ok ? safeUrl : null;
  }

  async function findAvailableQualityOptions(
    manifestUrl: string,
    sourceUrl: string,
  ): Promise<VideoQualityOption[]> {
    const available = await Promise.all(
      numericQualityOptions(manifestUrl).map(async (candidate) =>
        (await probeVariant(candidate.url, sourceUrl)) ? candidate : null,
      ),
    );

    return available.filter(
      (candidate): candidate is VideoQualityOption => candidate !== null,
    );
  }

  return Object.freeze({
    fetchMediaResponse,
    inspectManifest,
    findAvailableQualityOptions,
  });
}
