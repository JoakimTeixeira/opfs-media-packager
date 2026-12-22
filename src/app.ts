import { createDownloadPageServices } from "./app/download-page-services.ts";
import { isTopicAlreadyCompleted } from "./app/track-download-rules.ts";
import { createTrackVideoDownloader } from "./app/track-video-download.ts";
import { createVideoPackagingPipeline } from "./app/video-packaging-pipeline.ts";
import { createSingleVideoDownloadService } from "./app/single-video-download.ts";
import { createNonvideoTopicDownloadService } from "./app/nonvideo-topic-download.ts";
import { createManifestAnalysisService } from "./app/manifest-analysis.ts";
import { createTrackTopicSetupService } from "./app/track-topic-setup.ts";
import { createExistingDownloadIndexService } from "./app/existing-download-index.ts";
import { bindLocalDownloadFolderButton } from "./app/local-download-folder.ts";
import { createDownloadLocationService } from "./app/download-location.ts";
import { createDownloadPageControls } from "./app/download-page-controls.ts";
import { createDownloadPageStateService } from "./app/download-page-state.ts";
import {
  createDownloadPageElements,
  createDownloadPageState,
} from "./app/download-page-model.ts";
import { initializeDownloadRequestHandoffs } from "./app/download-request-handoff.ts";
import { createTrackVideoQueue } from "./app/track-video-queue.ts";
import { createSingleDocumentHandoff } from "./app/single-document-handoff.ts";
import { createCompletedDocumentSeeding } from "./app/completed-document-seeding.ts";
import { createTrackTopicQueue } from "./app/track-topic-queue.ts";
import { createTrackDownloadRunner } from "./app/track-download-runner.ts";

import { userError } from "./download-display.ts";
import { countTopicCompanionDocuments } from "./lib/materials/topic-assets.ts";

const elements = createDownloadPageElements();

const {
  manifestUrl,
  qualitySelect,
  filename,
  container,
  concurrency,
  analyzeButton,
  downloadButton,
  cancelButton,
  skipVideoButton,
  progress,
  subtitleNote,
  trackDownloadNote,
  trackResourcesPanel,
  trackOverallLabel,
  trackResourceCount,
  trackOverallProgressBar,
  trackResourceList,
  downloadCard,
  sourceHost,
  videoTitle,
  formatNote,
  downloadSubfolderStatus,
  downloadSubfolderInput,
  saveDownloadSubfolderButton,
  copyManifestButton,
} = elements;

const appState = createDownloadPageState();

const {
  hasResumableTrackPlan,
  updateDownloadButtonLabel,
  syncTrackPreferencesFromControls,
  setStatus,
  persistRun,
  setBusy,
  updateOutputNote,
} = createDownloadPageStateService({
  appState,
  elements,
  getTrackDownloadId: () => trackDownloadId,
  isTopicAlreadyCompleted,
});

const {
  currentDownloadSubfolder,
  restoreDownloadSubfolder,
  saveDownloadSubfolder,
  copyManifestUrl,
} = createDownloadLocationService({
  appState,
  input: downloadSubfolderInput,
  status: downloadSubfolderStatus,
  manifestUrl,
  setStatus,
});

const {
  loadExistingDownloadsIndex,
  refreshExistingDownloadsInBackground,
  findInProgressDownload,
  subscribeExistingDownloadEvictions,
  isAlreadyDownloadedFile,
  recordDownloadedRelativePath,
  selectLocalDownloadFolder,
} = createExistingDownloadIndexService({
  appState,
  currentDownloadSubfolder,
  setStatus,
});

bindLocalDownloadFolderButton(selectLocalDownloadFolder, userError);

function setFailure(title: string, error: unknown): void {
  setStatus(title, userError(error), "error");
}

updateOutputNote();

const downloadSubfolderReady = restoreDownloadSubfolder().catch((error) =>
  setFailure("Could not load download subfolder", error),
);

const {
  render: renderTrackResourceProgress,
  setProgress: setTrackResourceProgress,
  resourceId: trackResourceId,
  updateCurrentProgress: updateCurrentTrackResourceProgress,
  refreshOverallProgress: refreshTrackResourceProgress,
  saveBrowserDownload,
  runRegisteredBrowserDownload,
  monitorBrowserDownload,
  withDownloadTabKeepAlive,
  fetchText,
  fetchSegment,
  fetchSegmentGroup,
  subtitleText,
  resolvedBatchAssetName,
  collectDocumentSourceUrls,
  existingDocumentFilenameOnDisk,
  downloadTopicCompanionDocuments,
} = createDownloadPageServices({
  appState,
  currentDownloadSubfolder,
  recordDownloadedPath: recordDownloadedRelativePath,
  isAlreadyDownloadedFile,
  warningNote: subtitleNote,
  trackResourceElements: {
    panel: trackResourcesPanel,
    list: trackResourceList,
    count: trackResourceCount,
    overallLabel: trackOverallLabel,
    overallProgress: trackOverallProgressBar,
  },
});

const { analyze, applyQualityChoices, suppliedQualityChoices } =
  createManifestAnalysisService({
    appState,
    manifestUrl,
    qualitySelect,
    fetchText,
    setBusy,
    setStatus,
  });

const { remuxSegmentsAndSave } = createVideoPackagingPipeline({
  appState,
  progress,
  fetchSegment,
  fetchSegmentGroup,
  setStatus,
  persistRun,
  updateResourceProgress: updateCurrentTrackResourceProgress,
  saveBrowserDownload,
});

const { startDownload } = createSingleVideoDownloadService({
  appState,
  controls: {
    manifestUrl,
    quality: qualitySelect,
    filename,
    container,
    concurrency,
    progress,
  },
  fetchText,
  subtitleText,
  remuxSegmentsAndSave,
  saveBrowserDownload,
  withDownloadTabKeepAlive,
  setStatus,
  setBusy,
  persistRun,
  updateResourceProgress: updateCurrentTrackResourceProgress,
  isAlreadyDownloadedFile,
  currentDownloadSubfolder,
  loadExistingDownloadsIndex,
  downloadTopicCompanionDocuments,
});

/** Chooses the HLS manifest for one requested video quality in a track topic. */
/** Applies the track-wide settings to one topic before downloading it. */
const { prepareTrackTopic, recordCompletedTrackTopic } =
  createTrackTopicSetupService({
    appState,
    controls: {
      videoTitle,
      sourceHost,
      container,
      concurrency,
      filename,
      manifestUrl,
      subtitleNote,
      qualitySelect,
    },
    getTrackDownloadId: () => trackDownloadId,
    applyQualityChoices,
    suppliedQualityChoices,
    analyze,
    updateOutputNote,
  });

const { runDocumentsDownloadPhase, runNonVideoTrackTopic } =
  createNonvideoTopicDownloadService({
    appState,
    elements: {
      videoTitle,
      sourceHost,
      formatNote,
      subtitleNote,
      progress,
    },
    trackResourceId,
    setTrackResourceProgress,
    setBusy,
    withDownloadTabKeepAlive,
    setStatus,
    currentDownloadSubfolder,
    isAlreadyDownloadedFile,
    subtitleText,
    saveBrowserDownload,
    countTopicCompanionDocuments,
    downloadTopicCompanionDocuments,
    recordCompletedTrackTopic,
  });

const { downloadDirectTrackVideo, runHlsTrackVideo } =
  createTrackVideoDownloader({
    appState,
    elements: {
      videoTitle,
      sourceHost,
      filename,
      manifestUrl,
      subtitleNote,
      progress,
      container,
    },
    isAlreadyDownloadedFile,
    findInProgressDownload,
    monitorBrowserDownload,
    subtitleText,
    saveBrowserDownload,
    currentDownloadSubfolder,
    runRegisteredBrowserDownload,
    recordDownloadedRelativePath,
    setBusy,
    withDownloadTabKeepAlive,
    setStatus,
    prepareTrackTopic,
    startDownload,
  });

const { runTrackTopicVideos } = createTrackVideoQueue({
  appState,
  videoDownloader: {
    downloadDirectTrackVideo,
    runHlsTrackVideo,
  },
  collectDocumentSourceUrls,
  trackResourceId,
  setTrackResourceProgress,
  setStatus,
  skipVideoButton,
});

const { seedCompletedTrackDocuments } = createCompletedDocumentSeeding({
  downloadSubfolder: () => appState.downloadSubfolder,
  existingDocumentFilenameOnDisk,
  resolvedBatchAssetName,
  collectDocumentSourceUrls,
  isAlreadyDownloadedFile,
});

const { finalizeTrackQueueStatus, processTrackQueueTopic } =
  createTrackTopicQueue({
    appState,
    trackDownloadNote,
    runNonVideoTrackTopic,
    runTrackTopicVideos,
    runDocumentsDownloadPhase,
    recordCompletedTrackTopic,
    loadExistingDownloadsIndex,
    setStatus,
  });

const { runTrackDownloads } = createTrackDownloadRunner({
  appState,
  trackDownloadNote,
  hasResumableTrackPlan,
  updateDownloadButtonLabel,
  subscribeExistingDownloadEvictions,
  loadExistingDownloadsIndex,
  refreshExistingDownloadsInBackground,
  seedCompletedTrackDocuments,
  withDownloadTabKeepAlive,
  processTrackQueueTopic,
  setBusy,
  refreshTrackResourceProgress,
  finalizeTrackQueueStatus,
});

const preferencesReady = createDownloadPageControls({
  appState,
  elements: {
    analyzeButton,
    downloadButton,
    cancelButton,
    skipVideoButton,
    saveDownloadSubfolderButton,
    copyManifestButton,
    manifestUrl,
    qualitySelect,
    concurrency,
    container,
    filename,
    subtitleNote,
  },
  analyze,
  runTrackDownloads,
  startDownload,
  hasResumableTrackPlan,
  syncTrackPreferencesFromControls,
  updateDownloadButtonLabel,
  setStatus,
  setFailure,
  saveDownloadSubfolder,
  copyManifestUrl,
  updateOutputNote,
});

const { runSingleDocumentsHandoff } = createSingleDocumentHandoff({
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
});

const downloadRequestParameters = new URLSearchParams(location.search);
const downloadRequestId = downloadRequestParameters.get("download-request");
const trackDownloadId = downloadRequestParameters.get("track");

initializeDownloadRequestHandoffs({
  appState,
  elements: {
    downloadCard,
    videoTitle,
    sourceHost,
    container,
    concurrency,
    filename,
    subtitleNote,
    manifestUrl,
    trackDownloadNote,
  },
  downloadRequestId,
  trackDownloadId,
  preferencesReady,
  downloadSubfolderReady,
  runSingleDocumentsHandoff,
  analyze,
  applyQualityChoices,
  suppliedQualityChoices,
  startDownload,
  runTrackDownloads,
  renderTrackResourceProgress,
  setTrackResourceProgress,
  setStatus,
  setFailure,
  updateOutputNote,
});
