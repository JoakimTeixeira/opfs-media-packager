import type { DownloadPageState } from "./download-page-model.ts";
import {
  DEFAULT_DOWNLOAD_SUBFOLDER,
  downloadSubfolderOrDefault,
} from "../lib/downloads/download-subfolder.ts";

interface DownloadLocationDependencies {
  readonly appState: DownloadPageState;
  readonly input: HTMLInputElement;
  readonly status: HTMLElement;
  readonly manifestUrl: HTMLInputElement;
  readonly setStatus: (message: string, details?: string) => void;
}

export function createDownloadLocationService({
  appState,
  input,
  status,
  manifestUrl,
  setStatus,
}: DownloadLocationDependencies) {
  function currentDownloadSubfolder(): string {
    return downloadSubfolderOrDefault(
      [appState.downloadSubfolder, ...appState.trackFolderSegments]
        .filter(Boolean)
        .join("/"),
    );
  }

  function showDownloadSubfolder(): void {
    input.value = appState.downloadSubfolder;
    status.textContent = `Downloads / ${appState.downloadSubfolder}`;
  }

  async function restoreDownloadSubfolder(): Promise<void> {
    const stored = await chrome.storage.local.get({
      downloadSubfolder: DEFAULT_DOWNLOAD_SUBFOLDER,
    });

    appState.downloadSubfolder = downloadSubfolderOrDefault(
      stored.downloadSubfolder,
    );

    showDownloadSubfolder();
  }

  async function saveDownloadSubfolder(): Promise<void> {
    appState.downloadSubfolder = downloadSubfolderOrDefault(input.value);

    await chrome.storage.local.set({
      downloadSubfolder: appState.downloadSubfolder,
    });

    showDownloadSubfolder();

    setStatus(
      "Download subfolder saved",
      `Future files will go to Downloads / ${appState.downloadSubfolder}.`,
    );
  }

  async function copyManifestUrl(): Promise<void> {
    const value = manifestUrl.value.trim();

    if (!value) {
      return;
    }

    await navigator.clipboard.writeText(value);

    setStatus(
      "Manifest link copied",
      "You can paste the HLS manifest link wherever you need it.",
    );
  }

  return Object.freeze({
    currentDownloadSubfolder,
    restoreDownloadSubfolder,
    saveDownloadSubfolder,
    copyManifestUrl,
  });
}
