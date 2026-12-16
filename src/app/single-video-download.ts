import {
  parseHlsManifest,
  type MasterManifestAnalysis,
  type MediaManifestAnalysis,
} from "../hls-parser.ts";
import {
  outputFormatOrDefault,
  type OutputFormat,
} from "../lib/downloads/download-preferences.ts";
import { clampConcurrency } from "../lib/downloads/segments.ts";
import {
  countTopicCompanionDocuments,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { mediaFilename, subtitleFilename } from "../lib/shared/filename.ts";
import type { KnownSubtitleTrack } from "../lib/subtitles/subtitle-tracks.ts";
import {
  errorMessageOf,
  formatBytes,
  isAbortError,
} from "../download-display.ts";

type SingleVideoTerminalDownloadState = "cancelled" | "failed" | "interrupted";

type SingleVideoActiveDownloadState = "running" | "completed";

type SingleVideoDownloadStateName =
  SingleVideoActiveDownloadState | SingleVideoTerminalDownloadState;

interface SingleVideoDownloadState {
  manifestAnalysis: MasterManifestAnalysis | null;
  controller: AbortController | null;
  selectedSubtitleTrack: KnownSubtitleTrack | null;
  activeDownloadJob: {
    readonly state: SingleVideoDownloadStateName;
    readonly filename: string;
    readonly completedSegments: number;
    readonly totalSegments: number;
    readonly startedAt: number;
    readonly updatedAt?: number;
    readonly error?: string;
  } | null;
  trackRunActive: boolean;
  singleDownloadDocuments: TopicCompanionDocuments | null;
  trackExistingDownloads: Set<string> | null;
}

interface SingleVideoDownloadDependencies {
  readonly appState: SingleVideoDownloadState;
  readonly controls: {
    readonly manifestUrl: HTMLInputElement;
    readonly quality: HTMLSelectElement;
    readonly filename: HTMLInputElement;
    readonly container: HTMLSelectElement;
    readonly concurrency: HTMLSelectElement;
    readonly progress: HTMLProgressElement;
  };
  readonly fetchText: (url: string, signal: AbortSignal) => Promise<string>;
  readonly subtitleText: (
    track: KnownSubtitleTrack,
    signal: AbortSignal,
  ) => Promise<string>;
  readonly remuxSegmentsAndSave: (options: {
    readonly media: MediaManifestAnalysis;
    readonly audioMedia: MediaManifestAnalysis | null;
    readonly mediaManifestUrl: string;
    readonly parallel: number;
    readonly outputFormat: OutputFormat;
    readonly outputFilename: string;
    readonly embeddedSubtitle: string | null;
    readonly signal: AbortSignal;
  }) => Promise<number>;
  readonly saveBrowserDownload: (
    contents: Blob | Uint8Array | string,
    outputName: string,
    type: string,
    signal?: AbortSignal,
  ) => Promise<string>;
  readonly withDownloadTabKeepAlive: <T>(
    operation: () => Promise<T>,
  ) => Promise<T>;
  readonly setStatus: (message: string, details?: string) => void;
  readonly setBusy: (busy: boolean, downloadActive?: boolean) => void;
  readonly persistRun: (update: {
    readonly state?: SingleVideoDownloadStateName;
    readonly filename?: string;
    readonly completedSegments?: number;
    readonly totalSegments?: number;
    readonly error?: string;
  }) => void;
  readonly updateResourceProgress: (completed: number, total: number) => void;
  readonly isAlreadyDownloadedFile: (filename: string) => boolean;
  readonly currentDownloadSubfolder: () => string;
  readonly loadExistingDownloadsIndex: () => Promise<Set<string>>;
  readonly downloadTopicCompanionDocuments: (
    title: string,
    documents: TopicCompanionDocuments,
    signal: AbortSignal,
  ) => Promise<number>;
}

export function createSingleVideoDownloadService({
  appState,
  controls,
  fetchText,
  subtitleText,
  remuxSegmentsAndSave,
  saveBrowserDownload,
  withDownloadTabKeepAlive,
  setStatus,
  setBusy,
  persistRun,
  updateResourceProgress,
  isAlreadyDownloadedFile,
  currentDownloadSubfolder,
  loadExistingDownloadsIndex,
  downloadTopicCompanionDocuments,
}: SingleVideoDownloadDependencies) {
  async function finalizePostDownloadSubtitle(options: {
    readonly selectedSubtitleTrack: KnownSubtitleTrack | null;
    readonly outputFormat: OutputFormat;
    readonly outputFilename: string;
    readonly segmentCount: number;
    readonly outputBytes: number;
    readonly embeddedSubtitle: string | null;
    readonly signal: AbortSignal;
  }): Promise<void> {
    const {
      selectedSubtitleTrack,
      outputFormat,
      outputFilename,
      segmentCount,
      outputBytes,
      embeddedSubtitle,
      signal,
    } = options;

    if (!selectedSubtitleTrack || outputFormat !== "mp4") {
      const subtitleSummary = embeddedSubtitle ? " · subtitle embedded" : "";

      setStatus(
        `${outputFormat.toUpperCase()} download finished`,
        `${segmentCount} segments · ${formatBytes(outputBytes)} saved to Downloads / ${currentDownloadSubfolder()}${subtitleSummary}.`,
      );

      return;
    }

    try {
      const subtitleName = subtitleFilename(
        outputFilename,
        selectedSubtitleTrack.url,
      );

      if (!isAlreadyDownloadedFile(subtitleName)) {
        const contents = await subtitleText(selectedSubtitleTrack, signal);

        await saveBrowserDownload(contents, subtitleName, "text/vtt");
      }

      setStatus(
        "MP4 and subtitle finished",
        `${segmentCount} segments · ${formatBytes(outputBytes)} saved to Downloads / ${currentDownloadSubfolder()}.`,
      );
    } catch (subtitleError) {
      console.info("OPFS Media Packager subtitle download", subtitleError);

      setStatus(
        "Video finished; subtitle unavailable",
        "The video was saved, but the selected subtitle could not be added. Try the subtitle again from the video page.",
      );
    }
  }

  async function readCompleteMediaManifest(
    manifestUrl: string,
    signal: AbortSignal,
    typeError: string,
    incompleteError: string,
  ): Promise<MediaManifestAnalysis> {
    const analysis = parseHlsManifest(
      await fetchText(manifestUrl, signal),
      manifestUrl,
    );

    if (analysis.type !== "media") {
      throw new Error(typeError);
    }

    if (!analysis.complete) {
      throw new Error(incompleteError);
    }

    return analysis;
  }

  async function startDownload(): Promise<"completed" | "cancelled"> {
    if (!appState.manifestAnalysis) {
      throw new Error("Analyze the manifest first.");
    }

    const sourceUrl = controls.manifestUrl.value.trim();

    const selected =
      appState.manifestAnalysis.qualityOptions[Number(controls.quality.value)];

    const outputFormat = outputFormatOrDefault(controls.container.value);
    const outputFilename = mediaFilename(controls.filename.value, outputFormat);
    const selectedSubtitleTrack = appState.selectedSubtitleTrack;
    const controller = new AbortController();

    appState.controller = controller;

    appState.activeDownloadJob = Object.freeze({
      state: "running",
      filename: outputFilename,
      completedSegments: 0,
      totalSegments: 0,
      startedAt: Date.now(),
    });

    persistRun({});
    setBusy(true, true);

    return withDownloadTabKeepAlive(async () => {
      try {
        setStatus("Reading selected quality…");
        const selectedMediaUrl = selected.uri || sourceUrl;

        const media = await readCompleteMediaManifest(
          selectedMediaUrl,
          controller.signal,
          "Nested master manifests are not supported.",
          "Live or unfinished manifests are not supported.",
        );

        const audioMedia = selected.audioUri
          ? await readCompleteMediaManifest(
              selected.audioUri,
              controller.signal,
              "Separate audio manifest is incomplete or invalid.",
              "Separate audio manifest is incomplete or invalid.",
            )
          : null;

        controls.progress.max = media.segments.length;
        controls.progress.value = 0;
        updateResourceProgress(0, media.segments.length);
        persistRun({ totalSegments: media.segments.length });

        const embeddedSubtitle =
          selectedSubtitleTrack && outputFormat === "mkv"
            ? await subtitleText(selectedSubtitleTrack, controller.signal)
            : null;

        const outputBytes = await remuxSegmentsAndSave({
          media,
          audioMedia,
          mediaManifestUrl: selectedMediaUrl,
          parallel: clampConcurrency(Number(controls.concurrency.value)),
          outputFormat,
          outputFilename,
          embeddedSubtitle,
          signal: controller.signal,
        });

        await finalizePostDownloadSubtitle({
          selectedSubtitleTrack,
          outputFormat,
          outputFilename,
          segmentCount: media.segments.length,
          outputBytes,
          embeddedSubtitle,
          signal: controller.signal,
        });

        if (
          !appState.trackRunActive &&
          appState.singleDownloadDocuments &&
          countTopicCompanionDocuments(appState.singleDownloadDocuments) > 0
        ) {
          const singleTitle = outputFilename.replace(/\.(?:mp4|mkv)$/i, "");

          appState.trackExistingDownloads = await loadExistingDownloadsIndex();

          try {
            await downloadTopicCompanionDocuments(
              singleTitle,
              appState.singleDownloadDocuments,
              controller.signal,
            );
          } finally {
            appState.trackExistingDownloads = null;
          }
        }

        persistRun({
          state: "completed",
          completedSegments: media.segments.length,
        });

        return "completed";
      } catch (error) {
        if (isAbortError(error)) {
          persistRun({ state: "cancelled" });

          setStatus(
            "Download cancelled",
            "The partially written output file was discarded.",
          );

          return "cancelled";
        }

        persistRun({ state: "failed", error: errorMessageOf(error) });
        throw error;
      } finally {
        if (appState.activeDownloadJob?.state === "running") {
          persistRun({
            state: "interrupted",
            error:
              "The download page was closed or an unexpected error interrupted the run.",
          });
        }

        appState.controller = null;
        appState.activeDownloadJob = null;
        setBusy(false);
      }
    });
  }

  return Object.freeze({ startDownload });
}
