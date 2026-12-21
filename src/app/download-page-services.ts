import type { DownloadPageState } from "./download-page-model.ts";
import { createDocumentDownloadSetup } from "./document-download-setup.ts";
import { createDownloadSourceServices } from "./download-source-services.ts";
import { createBrowserDownloadService } from "../browser-download.ts";
import {
  createDownloadTrackResourceView,
  type TrackResourceElements,
} from "./track-progress.ts";

interface DownloadPageServicesDependencies {
  readonly appState: DownloadPageState;
  readonly currentDownloadSubfolder: () => string;
  readonly recordDownloadedPath: (relativePath: string) => void;
  readonly isAlreadyDownloadedFile: (filename: string) => boolean;
  readonly warningNote: HTMLElement;
  readonly trackResourceElements: TrackResourceElements;
}

export function createDownloadPageServices({
  appState,
  currentDownloadSubfolder,
  recordDownloadedPath,
  isAlreadyDownloadedFile,
  warningNote,
  trackResourceElements,
}: DownloadPageServicesDependencies) {
  const trackResourceView = createDownloadTrackResourceView(
    appState,
    trackResourceElements,
  );

  const browserDownloads = createBrowserDownloadService({
    currentSubfolder: currentDownloadSubfolder,
    recordDownloadedPath,
    updateProgress: trackResourceView.updateCurrentProgress,
    getKeepAliveDepth: () => appState.keepAliveDepth,
    setKeepAliveDepth: (depth) => {
      appState.keepAliveDepth = depth;
    },
  });

  const sourceServices = createDownloadSourceServices({ appState });

  const documentServices = createDocumentDownloadSetup({
    appState,
    currentDownloadSubfolder,
    saveBrowserDownload: browserDownloads.save,
    isAlreadyDownloadedFile,
    warningNote,
  });

  return Object.freeze({
    ...sourceServices,
    ...documentServices,
    ...trackResourceView,
    saveBrowserDownload: browserDownloads.save,
    runRegisteredBrowserDownload: browserDownloads.runRegisteredDownload,
    monitorBrowserDownload: browserDownloads.monitorDownload,
    withDownloadTabKeepAlive: browserDownloads.withTabKeepAlive,
  });
}
