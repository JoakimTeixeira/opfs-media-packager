import { createSegmentDownloader } from "./segment-download.ts";
import { createSourceMediaService } from "./source-media.ts";
import { throwIfAborted } from "./document-batch-state.ts";

interface DownloadSourceServicesDependencies {
  readonly appState: {
    readonly sourceTabId: number | null;
    readonly sourcePageUrl: string;
  };
}

export function createDownloadSourceServices({
  appState,
}: DownloadSourceServicesDependencies) {
  const sourceMedia = createSourceMediaService(() => ({
    tabId: appState.sourceTabId,
    url: appState.sourcePageUrl,
  }));

  const segmentDownloads = createSegmentDownloader({
    fetchFromSourcePage: sourceMedia.fetchFromSourcePage,
    fetchDirectMedia: sourceMedia.fetchDirectMedia,
    getSourcePage: () => ({
      tabId: appState.sourceTabId,
      url: appState.sourcePageUrl,
    }),
    throwIfAborted,
    bytesFromBase64: sourceMedia.bytesFromBase64,
    isSameOriginUrl: sourceMedia.isSameOriginUrl,
  });

  return Object.freeze({ ...sourceMedia, ...segmentDownloads });
}
