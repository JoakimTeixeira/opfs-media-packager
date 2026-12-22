import {
  createSubtitleResolver,
  uniqueSubtitles,
} from "./background/subtitle-resolver.ts";
import { validatedDocumentsRecord } from "./background/document-validation.ts";
import {
  createExportFrameService,
  DIAGRAM_FRAME_PREFIX,
  SLIDES_FRAME_PREFIX,
} from "./background/export-frame-service.ts";
import { createManifestInspector } from "./background/manifest-inspector.ts";
import { createTrackScanStore } from "./background/track-scan-store.ts";
import { mergeTrackDownloadPreferences } from "./background/track-download-preference-update.ts";
import { createDetectionMessageHandlers } from "./background/detection-message-handlers.ts";
import { createDownloadRequestHandlers } from "./background/download-request-message-handlers.ts";
import { createFrameDocumentMessageHandlers } from "./background/frame-document-message-handlers.ts";
import { createTrackProbeMessageHandlers } from "./background/track-probe-message-handlers.ts";
import { createTrackScanMessageHandlers } from "./background/track-scan-message-handlers.ts";
import { createTrackDownloadMessageHandlers } from "./background/track-download-message-handlers.ts";
import { createManifestRecordingService } from "./background/manifest-recording.ts";
import { createMediaAuthorizationService } from "./background/media-authorization.ts";
import { createHiddenFrameNetworkCapture } from "./background/hidden-frame-network-capture.ts";
import {
  documentsOnlyStream,
  extractFrameDocuments,
} from "./background/topic-document-stream.ts";
import {
  createAsyncExportHandler,
  errorMessage,
  ensureMainWorldProbeInjected,
  hiddenFrameKey,
  isPresent,
  originOfUrl,
  partitionSameOriginTopics,
  pauseMs,
  resolveActiveHeadlessProbe as resolveActiveHeadlessProbeById,
  resolveHiddenFrameProbe as findHiddenFrameProbe,
} from "./background/background-helpers.ts";
import { registerRuntimeMessageRouter } from "./background/runtime-message-router.ts";
import { registerBackgroundEvents } from "./background/background-event-registration.ts";
import { createOpenTrackDownloadHandler } from "./background/open-track-download-handler.ts";
import { createQualityRefreshService } from "./background/quality-refresh.ts";
import { createTrackTopicDiscoveryService } from "./background/track-topic-discovery.ts";
import { createTrackProbeStreamStore } from "./background/track-probe-stream-store.ts";
import { createTrackRuntime } from "./background/track-runtime.ts";
import { registerDownloadFilenameTargets } from "./background/download-filename-registration.ts";
import { createEmbedPlayerProbe } from "./background/embed-player-probe.ts";
import { createSourceStreamRefresher } from "./background/source-stream-refresh.ts";
import { createTrackStreamRecorder } from "./background/track-stream-recorder.ts";
import { createPageMediaBridge } from "./background/page-media-bridge.ts";
import { createTabDetectionState } from "./background/tab-detection-state.ts";
import { outlineKey } from "./background/session-keys.ts";
import { createSubtitleRecordingService } from "./background/subtitle-recording.ts";
import { createSubtitleInspector } from "./background/subtitle-inspector.ts";
import { createStreamProbeService } from "./background/stream-probe.ts";
import { createWorkerRuntime } from "./background/worker-runtime.ts";
import type {
  ActiveHeadlessProbe,
  HiddenFrameProbe,
  PendingHiddenFrame,
} from "./background/types.ts";
import { uniqueQualityOptions } from "./background/track-topic-stream-merge.ts";
import { subtitleKind } from "./background-media.ts";
import { mergeTopicCompanionDocuments } from "./lib/materials/topic-assets.ts";
import { topicNumberPrefix } from "./lib/materials/topic-asset-filenames.ts";
import { isMismatchedTopicMarkdownTitle } from "./lib/track/track-uniqueness.ts";
import { validTabId } from "./lib/security/security.ts";
import {
  externalRecord,
  type ExternalRecord,
} from "./lib/security/external-values.ts";

const { fetchFromTrackPage, handlePageMediaResult } = createPageMediaBridge();
const mediaAuthorizationRuleId = 910001;

const resolveHiddenFrameProbe = (
  tabId: number,
  frameId = 0,
  parentFrameId = -1,
) =>
  findHiddenFrameProbe(
    hiddenFrameProbes,
    hiddenFrameKey,
    tabId,
    frameId,
    parentFrameId,
  );

const resolveActiveHeadlessProbe = (
  message: ExternalRecord,
  sender: chrome.runtime.MessageSender,
) => resolveActiveHeadlessProbeById(activeHeadlessProbes, message, sender);

const {
  isAllowedDownloadTargetUrl,
  isSafeDownloadTarget,
  toMutableSessionRule,
  authorizeMediaUrl,
  authorizeDownloadMedia,
} = createMediaAuthorizationService(mediaAuthorizationRuleId);

const pendingDownloadTargets = new Map<string, string>();
const activeHeadlessProbes = new Map<string, ActiveHeadlessProbe>();
const activeScanWorkerTabs = new Map<string, Set<number>>();
const pendingHiddenFrameReady = new Map<string, PendingHiddenFrame>();
const hiddenFrameProbes = new Map<string, HiddenFrameProbe>();

const trackScanStore = createTrackScanStore();

const { storeDiscoveredTopic, storeDiscoveredTopicAndAdvance } =
  createTrackTopicDiscoveryService({
    updateTrackScan: trackScanStore.updateTrackScan,
  });

const INSPECT_CONCURRENCY = 10;
const WORKER_TAB_CONCURRENCY = 4;
const HIDDEN_IFRAME_CONCURRENCY = 3;

const {
  runtime: workerRuntime,
  scheduleWorkerEarlyAdvance,
  clearWorkerEarlyAdvance,
  enqueueDetection,
  setAdvanceWorkerProbe,
} = createWorkerRuntime();

const tabState = createTabDetectionState();

const { getState, synchronizePageState, clearExtensionPageState, setState } =
  tabState;

const { storeProbedStream, storeProbeSubtitles } = createTrackProbeStreamStore({
  getTabProbe: trackScanStore.getTabProbe,
  getTrackScan: trackScanStore.getTrackScan,
  getState,
  updateTrackScan: trackScanStore.updateTrackScan,
  storeDiscoveredTopic,
  scheduleWorkerEarlyAdvance,
});

// A track probe is one hidden tab used to open a topic and observe its video
// request without interrupting the tab where the viewer is studying.

/**
 * Refreshes saved master URLs and recovers quality options for any detected
 * stream whose initial manifest inspection returned an empty quality list.
 */
const { fetchMediaResponse, inspectManifest, findAvailableQualityOptions } =
  createManifestInspector({ fetchFromTrackPage });

const { inspectSubtitle } = createSubtitleInspector({
  fetchMediaResponse,
  fetchFromTrackPage,
});

const { resolveExtraSubtitle, resolveExtraSubtitleList } =
  createSubtitleResolver(inspectSubtitle);

const { buildProbedStream, inspectAuthorizedManifest } =
  createStreamProbeService({
    authorizationRuleId: mediaAuthorizationRuleId,
    authorizeMediaUrl,
    inspectManifest,
    findAvailableQualityOptions,
    uniqueQualityOptions,
    resolveExtraSubtitleList,
    uniqueSubtitles,
  });

const { refreshStoredQualityOptions, persistRefreshedStreams } =
  createQualityRefreshService({
    getState,
    inspectAuthorizedManifest,
    mediaAuthorizationRuleId,
    findAvailableQualityOptions,
    enqueueDetection,
    setState,
  });

const { resolveEmbedPlayerStream } = createEmbedPlayerProbe({
  authorizationRuleId: mediaAuthorizationRuleId,
  toMutableSessionRule,
  buildProbedStream,
  resolveExtraSubtitleList,
});

const { triggerProbeNavigation, advanceWorkerProbe, runHeadlessTrackScan } =
  createTrackRuntime({
    pendingHiddenFrameReady,
    originOfUrl,
    resolveExtraSubtitle,
    isPresent,
    getTrackScan: trackScanStore.getTrackScan,
    incrementCheckedTopicCount: trackScanStore.incrementCheckedTopicCount,
    mediaAuthorizationRuleId,
    workerRuntime,
    hiddenFrameProbes,
    inspectConcurrency: INSPECT_CONCURRENCY,
    hiddenFrameKey,
    activeHeadlessProbes,
    buildProbedStream,
    resolveEmbedPlayerStream,
    storeDiscoveredTopic,
    storeDiscoveredTopicAndAdvance,
    documentsOnlyStream,
    ensureMainWorldProbeInjected,
    pauseMs,
    hiddenIframeConcurrency: HIDDEN_IFRAME_CONCURRENCY,
    markTrackScanReady: trackScanStore.markTrackScanReady,
    activeScanWorkerTabs,
    clearWorkerEarlyAdvance,
    getTabProbe: trackScanStore.getTabProbe,
    workerTabConcurrency: WORKER_TAB_CONCURRENCY,
    storeProbeSubtitles,
    extractFrameDocuments,
    getState,
    uniqueSubtitles,
    partitionSameOriginTopics,
  });

setAdvanceWorkerProbe(advanceWorkerProbe);

const capturedInHiddenFrame = createHiddenFrameNetworkCapture({
  resolveHiddenFrameProbe,
  buildProbedStream,
});

const {
  recordManifest,
  fetchActiveTabHeading,
  isGenericStreamTitle,
  matchedOutlineTopic,
} = createManifestRecordingService({
  capturedInHiddenFrame,
  inspectAuthorizedManifest,
  mediaAuthorizationRuleId,
  getState,
  findAvailableQualityOptions,
  enqueueDetection,
  synchronizePageState,
  currentTabGeneration: tabState.currentTabGeneration,
  clearExtensionPageState,
  setState,
  storeProbedStream,
});

const { recordTrackStream, recordPageDirectVideo } = createTrackStreamRecorder({
  mediaAuthorizationRuleId,
  hiddenFrameProbes,
  hiddenFrameKey,
  getTabProbe: trackScanStore.getTabProbe,
  enqueueDetection,
  synchronizePageState,
  setState,
  storeProbedStream,
  buildProbedStream,
  resolveEmbedPlayerStream,
  fetchActiveTabHeading,
});

const { recordSubtitle, recordPageSubtitles, collectActiveTabSubtitles } =
  createSubtitleRecordingService({
    getState,
    setState,
    enqueueDetection,
    hiddenFrameProbes,
    hiddenFrameKey,
    resolveHiddenFrameProbe,
    resolveExtraSubtitle,
    inspectSubtitle,
    storeProbeSubtitles,
    isSubtitleUrl: subtitleKind,
  });

registerBackgroundEvents({
  recordManifest,
  recordSubtitle,
  lifecycle: {
    clearWorkerEarlyAdvance,
    getTabProbe: trackScanStore.getTabProbe,
    enqueueDetection,
    clearExtensionPageState,
    synchronizePageState,
    resetPageState: tabState.resetPageState,
    ensureMainWorldProbeInjected,
    triggerProbeNavigation,
    advanceWorkerProbe,
  },
});

const extensionOrigin = chrome.runtime.getURL("");

const exportFrameService = createExportFrameService(extensionOrigin);

const { handleExportFrameReady, exportExcalidrawSvg, exportSlidesToPdf } =
  exportFrameService;

registerDownloadFilenameTargets(pendingDownloadTargets);

const handleAsyncExport = createAsyncExportHandler(errorMessage);

const { handleOpenTrackDownload } = createOpenTrackDownloadHandler({
  getTrackScan: trackScanStore.getTrackScan,
  errorMessage,
});

const detectionMessageHandlers = createDetectionMessageHandlers({
  validTabId,
  enqueueDetection,
  synchronizePageState,
  refreshStoredQualityOptions,
  outlineKey,
  fetchActiveTabHeading,
  matchedOutlineTopic,
  topicNumberPrefix,
  isGenericStreamTitle,
  persistRefreshedStreams,
  collectActiveTabSubtitles,
  validatedDocumentsRecord,
  externalRecord,
  mergeTopicCompanionDocuments,
  isMismatchedTopicMarkdownTitle,
  uniqueSubtitles,
  originOfUrl,
  ensureMainWorldProbeInjected,
  setState,
});

const downloadRequestMessageHandlers = createDownloadRequestHandlers({
  isAllowedDownloadTargetUrl,
  isSafeDownloadTarget,
  pendingDownloadTargets,
  extensionOrigin,
  authorizeDownloadMedia,
  validTabId,
  fetchFromTrackPage,
  errorMessage,
  handlePageMediaResult,
});

const frameDocumentMessageHandlers = createFrameDocumentMessageHandlers({
  hiddenFrameProbes,
  hiddenFrameKey,
  recordPageSubtitles,
  pendingHiddenFrameReady,
  originOfUrl,
  handleExportFrameReady,
  diagramFramePrefix: DIAGRAM_FRAME_PREFIX,
  slidesFramePrefix: SLIDES_FRAME_PREFIX,
  enqueueDetection,
  synchronizePageState,
  setState,
});

const trackProbeMessageHandlers = createTrackProbeMessageHandlers({
  hiddenFrameProbes,
  hiddenFrameKey,
  recordTrackStream,
  recordPageDirectVideo,
  resolveActiveHeadlessProbe,
});

const trackScanMessageHandlers = createTrackScanMessageHandlers({
  originOfUrl,
  outlineKey,
  enqueueDetection,
  synchronizePageState,
  setTrackScan: trackScanStore.setTrackScan,
  getTrackScan: trackScanStore.getTrackScan,
  runHeadlessTrackScan,
  errorMessage,
});

const { refreshStreamFromSource } = createSourceStreamRefresher({
  resolveEmbedPlayerStream,
  buildProbedStream,
  mediaAuthorizationRuleId,
  rescan: { ...trackScanStore, runHeadlessTrackScan },
});

const trackDownloadMessageHandlers = createTrackDownloadMessageHandlers({
  handleOpenTrackDownload,
  handleAsyncExport,
  exportExcalidrawSvg,
  exportSlidesToPdf,
  mergeTrackDownloadPreferences,
  refreshStreamFromSource,
});

registerRuntimeMessageRouter({
  detection: detectionMessageHandlers,
  downloadRequests: downloadRequestMessageHandlers,
  frameDocuments: frameDocumentMessageHandlers,
  trackProbes: trackProbeMessageHandlers,
  trackScans: trackScanMessageHandlers,
  trackDownloads: trackDownloadMessageHandlers,
  extensionOrigin,
  authorizeDownloadMedia,
});
