import { safeMediaUrl } from "../lib/security/security.ts";
import { hlsManifestKind, directQualityOption } from "../background-media.ts";
import { isExtensionOwnedPageUrl } from "../lib/media/stream-collection.ts";
import { isDirectVideoUrl } from "../lib/media/stream-identity.ts";
import { uniqueQualityOptions } from "./track-topic-stream-merge.ts";
import type {
  HlsMasterMetadata,
  VideoQualityOption,
} from "../lib/media/hls-master.ts";
import type { ProbedStream, TabDetectionState } from "./types.ts";

const HTTP_SUCCESS_STATUS_MINIMUM = 200;
const HTTP_CLIENT_ERROR_STATUS_MINIMUM = 400;

interface ManifestRecordingPreparationDependencies {
  readonly capturedInHiddenFrame: (
    details: chrome.webRequest.OnCompletedDetails,
  ) => Promise<boolean>;
  readonly enqueueDetection: <Value>(
    task: () => Promise<Value>,
  ) => Promise<Value>;
  readonly clearExtensionPageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<void>;
}

interface ManifestRecordingPageContext {
  readonly tabId: number;
  readonly pageUrl: string;
  readonly tabTitle: string;
}

interface ManifestPageGenerationDependencies {
  readonly enqueueDetection: ManifestRecordingPreparationDependencies["enqueueDetection"];
  readonly synchronizePageState: (
    tabId: number,
    pageUrl: string,
  ) => Promise<TabDetectionState>;
  readonly currentTabGeneration: (tabId: number) => number;
}

/** Binds a manifest to the synchronized page generation before asynchronous inspection. */
export async function captureManifestPageGeneration(
  tabId: number,
  pageUrl: string,
  dependencies: ManifestPageGenerationDependencies,
): Promise<number | null> {
  return dependencies.enqueueDetection(async () => {
    const tab = await chrome.tabs.get(tabId).catch(() => null);

    if (tab?.url !== pageUrl) {
      return null;
    }

    await dependencies.synchronizePageState(tabId, pageUrl);

    return dependencies.currentTabGeneration(tabId);
  });
}

function isEligibleManifestResponse(
  details: chrome.webRequest.OnCompletedDetails,
  isHls: boolean,
  isDirect: boolean,
): boolean {
  const successfulResponse =
    details.statusCode >= HTTP_SUCCESS_STATUS_MINIMUM &&
    details.statusCode < HTTP_CLIENT_ERROR_STATUS_MINIMUM;

  return details.tabId >= 0 && successfulResponse && (isHls || isDirect);
}

export async function prepareManifestRecording(
  details: chrome.webRequest.OnCompletedDetails,
  dependencies: ManifestRecordingPreparationDependencies,
): Promise<ManifestRecordingPageContext | null> {
  const isHls = hlsManifestKind(details.url);

  const isDirect =
    Boolean(safeMediaUrl(details.url)) && isDirectVideoUrl(details.url);

  if (!isEligibleManifestResponse(details, isHls, isDirect)) {
    return null;
  }

  if ((await dependencies.capturedInHiddenFrame(details)) || !isHls) {
    return null;
  }

  const tabId = details.tabId;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const pageUrl = tab?.url || "";

  if (!pageUrl) {
    return null;
  }

  if (isExtensionOwnedPageUrl(pageUrl, chrome.runtime.getURL(""))) {
    await dependencies.enqueueDetection(async () => {
      const currentTab = await chrome.tabs.get(tabId).catch(() => null);

      if (currentTab?.url === pageUrl) {
        await dependencies.clearExtensionPageState(tabId, pageUrl);
      }
    });

    return null;
  }

  return { tabId, pageUrl, tabTitle: tab?.title || "" };
}

export async function resolveManifestQualityOptions(
  manifestUrl: string,
  sourceUrl: string,
  detectedUrl: string,
  metadata: HlsMasterMetadata,
  existing: ProbedStream | undefined,
  findAvailableQualityOptions: (
    manifestUrl: string,
    pageUrl: string,
  ) => Promise<readonly VideoQualityOption[]>,
): Promise<VideoQualityOption[]> {
  const detectedQualityOption = metadata.isMaster
    ? null
    : directQualityOption(detectedUrl);

  const needsPlayerOptions =
    !existing && !(metadata.isMaster && metadata.qualityOptions.length > 0);

  const playerQualityOptions = needsPlayerOptions
    ? await findAvailableQualityOptions(manifestUrl, sourceUrl)
    : [];

  return uniqueQualityOptions(
    [
      ...metadata.qualityOptions,
      detectedQualityOption,
      ...playerQualityOptions,
    ].filter(
      (option): option is VideoQualityOption =>
        option !== null && option !== undefined,
    ),
  );
}
