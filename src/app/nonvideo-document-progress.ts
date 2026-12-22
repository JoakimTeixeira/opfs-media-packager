import type { TrackTopicDownload } from "./track-download-types.ts";
import type { countTopicCompanionDocuments } from "../lib/materials/topic-assets.ts";

export function configureDocumentsOnlyProgress(
  item: TrackTopicDownload,
  topicTitle: string,
  countCompanionDocuments: typeof countTopicCompanionDocuments,
  progress: HTMLProgressElement,
  setStatus: (title: string, details?: string) => void,
): void {
  const totalSteps = Math.max(countCompanionDocuments(item.documents), 1);

  setStatus("Downloading companion documents…", topicTitle);
  progress.max = totalSteps;
  progress.value = 0;
}

export function setDocumentsOnlyCompletionStatus(
  savedCount: number,
  progress: HTMLProgressElement,
  currentDownloadSubfolder: () => string,
  setStatus: (title: string, details?: string) => void,
): void {
  progress.value = progress.max;

  const downloadFolder = `Downloads / ${currentDownloadSubfolder()}`;
  const hasSavedFiles = savedCount > 0;

  const statusTitle = hasSavedFiles
    ? "Companion documents finished"
    : "Companion documents already present";

  const fileLabel = savedCount === 1 ? "file" : "files";

  const statusDetails = hasSavedFiles
    ? `${savedCount} ${fileLabel} saved to ${downloadFolder}.`
    : `All companion documents already exist in ${downloadFolder}.`;

  setStatus(statusTitle, statusDetails);
}
