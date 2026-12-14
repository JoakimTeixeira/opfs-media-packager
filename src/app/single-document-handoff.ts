import {
  countTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { sanitizeFilenameStem } from "../lib/shared/filename.ts";
import { isAbortError } from "../download-display.ts";
import type { ThrownValue } from "../lib/security/external-values.ts";

interface SingleDocumentHandoff {
  readonly title?: string;
  readonly documents?: TopicCompanionDocuments | null;
}

interface SingleDocumentHandoffState {
  controller: AbortController | null;
  trackExistingDownloads: Set<string> | null;
  singleDownloadDocuments: TopicCompanionDocuments | null;
}

interface SingleDocumentHandoffDependencies {
  readonly appState: SingleDocumentHandoffState;
  readonly elements: {
    readonly videoTitle: HTMLElement;
    readonly sourceHost: HTMLElement;
    readonly formatNote: HTMLElement;
    readonly manifestUrl: HTMLInputElement;
    readonly filename: HTMLInputElement;
    readonly progress: HTMLProgressElement;
  };
  readonly currentDownloadSubfolder: () => string;
  readonly loadExistingDownloadsIndex: () => Promise<Set<string>>;
  readonly downloadTopicCompanionDocuments: (
    title: string,
    documents: TopicCompanionDocuments | undefined,
    signal: AbortSignal,
    progress: { readonly onStepDone: () => void },
  ) => Promise<number>;
  readonly setBusy: (busy: boolean, downloadActive?: boolean) => void;
  readonly withDownloadTabKeepAlive: <T>(
    operation: () => Promise<T>,
  ) => Promise<T>;
  readonly setStatus: (title: string, details?: string) => void;
  readonly setFailure: (title: string, error: ThrownValue) => void;
}

export function createSingleDocumentHandoff(
  dependencies: SingleDocumentHandoffDependencies,
) {
  const {
    appState,
    elements: {
      videoTitle,
      sourceHost,
      formatNote,
      manifestUrl,
      filename,
      progress,
    },
    currentDownloadSubfolder,
    loadExistingDownloadsIndex,
    downloadTopicCompanionDocuments,
    setBusy,
    withDownloadTabKeepAlive,
    setStatus,
    setFailure,
  } = dependencies;

  async function runSingleDocumentsHandoff(
    handoffDownload: SingleDocumentHandoff,
  ): Promise<void> {
    const topicTitle = handoffDownload.title || "Companion documents";

    const totalSteps = Math.max(
      countTopicCompanionDocuments(handoffDownload.documents),
      1,
    );

    videoTitle.textContent = topicTitle;
    sourceHost.textContent = "Companion documents";
    formatNote.textContent = "Markdown, images, PDFs, diagrams, and slides";
    manifestUrl.value = "";
    filename.value = sanitizeFilenameStem(topicTitle);
    const controller = new AbortController();

    appState.controller = controller;
    setBusy(true, true);

    await withDownloadTabKeepAlive(async () => {
      try {
        setStatus("Downloading companion documents…", topicTitle);
        progress.max = totalSteps;
        progress.value = 0;
        appState.trackExistingDownloads = await loadExistingDownloadsIndex();

        const savedCount = await downloadTopicCompanionDocuments(
          topicTitle,
          handoffDownload.documents || undefined,
          controller.signal,
          {
            onStepDone: () => {
              progress.value = Math.min(progress.value + 1, progress.max);
            },
          },
        );

        progress.value = progress.max;

        setStatus(
          "Companion documents finished",
          `${savedCount} file${savedCount === 1 ? "" : "s"} saved to Downloads / ${currentDownloadSubfolder()}.`,
        );
      } catch (error) {
        if (isAbortError(error)) {
          setStatus(
            "Download cancelled",
            "Companion documents download cancelled.",
          );

          return;
        }

        setFailure("Companion documents download failed", error);
      } finally {
        appState.controller = null;
        appState.trackExistingDownloads = null;
        setBusy(false);
      }
    });
  }

  return Object.freeze({ runSingleDocumentsHandoff });
}
