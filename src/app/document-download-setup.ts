import { createDocumentExportService } from "./document-export.ts";
import { createDocumentResourceDownloads } from "./document-resource-downloads.ts";
import { createTopicDocumentDownloadService } from "./topic-document-download.ts";
import type { DownloadPageState } from "./download-page-model.ts";

interface DocumentDownloadSetupDependencies {
  readonly appState: DownloadPageState;
  readonly currentDownloadSubfolder: () => string;
  readonly saveBrowserDownload: (
    contents: Blob | Uint8Array | string,
    outputName: string,
    type: string,
    signal?: AbortSignal,
  ) => Promise<string>;
  readonly isAlreadyDownloadedFile: (filename: string) => boolean;
  readonly warningNote: HTMLElement;
}

export function createDocumentDownloadSetup({
  appState,
  currentDownloadSubfolder,
  saveBrowserDownload,
  isAlreadyDownloadedFile,
  warningNote,
}: DocumentDownloadSetupDependencies) {
  const documentExport = createDocumentExportService({
    currentDownloadSubfolder,
    existingDownloads: () => appState.trackExistingDownloads,
    isAlreadyDownloadedFile,
  });

  const resourceDownloads = createDocumentResourceDownloads({
    documentExport,
    saveBrowserDownload,
    currentDownloadSubfolder,
    isAlreadyDownloadedFile,
  });

  const topicDownload = createTopicDocumentDownloadService({
    downloadFiles: resourceDownloads.downloadDocumentFiles,
    downloadLinks: resourceDownloads.downloadDocumentLinks,
    downloadNotes: resourceDownloads.downloadDocumentNotes,
    collectDocumentSourceUrls: documentExport.collectDocumentSourceUrls,
    saveBrowserDownload,
    isAlreadyDownloadedFile,
    setWarningMessage: (warning) => {
      warningNote.hidden = false;
      warningNote.textContent = warning;
    },
  });

  return Object.freeze({
    resolvedBatchAssetName: documentExport.resolvedBatchAssetName,
    collectDocumentSourceUrls: documentExport.collectDocumentSourceUrls,
    existingDocumentFilenameOnDisk:
      documentExport.existingDocumentFilenameOnDisk,
    downloadDocumentFiles: resourceDownloads.downloadDocumentFiles,
    downloadDocumentLinks: resourceDownloads.downloadDocumentLinks,
    downloadDocumentNotes: resourceDownloads.downloadDocumentNotes,
    downloadTopicCompanionDocuments:
      topicDownload.downloadTopicCompanionDocuments,
  });
}
