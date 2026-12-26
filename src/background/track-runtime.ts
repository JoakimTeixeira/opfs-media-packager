import { createTrackTabProbe } from "./track-tab-probe.ts";
import { createWorkerTabProbe } from "./worker-tab-probe.ts";
import { createHiddenFramePageService } from "./hidden-frame-page-service.ts";
import { createHiddenFrameTopicNavigation } from "./hidden-frame-topic-navigation.ts";
import { createHiddenFrameTopicOrchestration } from "./hidden-frame-topic-orchestration.ts";
import { createHiddenFrameFinalizer } from "./hidden-frame-finalizer.ts";
import { createHiddenIframeTrackScan } from "./hidden-iframe-track-scan.ts";
import { createHiddenFrameLinkedProbe } from "./hidden-frame-linked-probe.ts";
import { createHeadlessTrackScan } from "./headless-track-scan.ts";
import { createWorkerWindowLifecycle } from "./worker-window-lifecycle.ts";
import {
  createHiddenFrameObserverService,
  type HiddenFrameObserver,
} from "./hidden-frame-observer.ts";
import { createCurrentTopicSeedService } from "./current-topic-seed.ts";
import type { HiddenFrameObservationOptions } from "./types.ts";

type TrackRuntimeDependencies = Pick<
  Parameters<typeof createHiddenFramePageService>[0],
  | "pendingHiddenFrameReady"
  | "originOfUrl"
  | "resolveExtraSubtitle"
  | "isPresent"
  | "getTrackScan"
  | "incrementCheckedTopicCount"
> &
  Pick<
    Parameters<typeof createHiddenFrameObserverService>[0],
    "hiddenFrameKey" | "hiddenFrameProbes"
  > &
  Pick<
    Parameters<typeof createHiddenFrameFinalizer>[0],
    | "buildProbedStream"
    | "extractFrameDocuments"
    | "storeDiscoveredTopic"
    | "storeDiscoveredTopicAndAdvance"
    | "documentsOnlyStream"
  > &
  Pick<Parameters<typeof createHiddenFrameLinkedProbe>[0], "pauseMs"> &
  Pick<
    Parameters<typeof createTrackTabProbe>[0],
    | "activeHeadlessProbes"
    | "buildProbedStream"
    | "resolveEmbedPlayerStream"
    | "storeDiscoveredTopic"
    | "storeDiscoveredTopicAndAdvance"
    | "documentsOnlyStream"
    | "ensureMainWorldProbeInjected"
  > &
  Pick<
    Parameters<typeof createWorkerWindowLifecycle>[0],
    | "markTrackScanReady"
    | "activeScanWorkerTabs"
    | "clearWorkerEarlyAdvance"
    | "getTabProbe"
  > &
  Pick<
    Parameters<typeof createWorkerTabProbe>[0],
    "workerTabConcurrency" | "storeProbeSubtitles" | "extractFrameDocuments"
  > &
  Pick<
    Parameters<typeof createCurrentTopicSeedService>[0],
    "getState" | "uniqueSubtitles"
  > &
  Pick<
    Parameters<typeof createHiddenIframeTrackScan>[0],
    "partitionSameOriginTopics"
  > & {
    mediaAuthorizationRuleId: number;
    workerRuntime: { nextAuthorizationSlot: number };
    inspectConcurrency: number;
    hiddenIframeConcurrency: number;
  };

export function createTrackRuntime(dependencies: TrackRuntimeDependencies) {
  const {
    pendingHiddenFrameReady,
    originOfUrl,
    resolveExtraSubtitle,
    isPresent,
    getTrackScan,
    incrementCheckedTopicCount,
    mediaAuthorizationRuleId,
    workerRuntime,
    hiddenFrameProbes,
    inspectConcurrency,
    hiddenFrameKey,
    activeHeadlessProbes,
    buildProbedStream,
    resolveEmbedPlayerStream,
    storeDiscoveredTopic,
    storeDiscoveredTopicAndAdvance,
    documentsOnlyStream,
    ensureMainWorldProbeInjected,
    pauseMs,
    hiddenIframeConcurrency,
    markTrackScanReady,
    activeScanWorkerTabs,
    clearWorkerEarlyAdvance,
    getTabProbe,
    workerTabConcurrency,
    storeProbeSubtitles,
    extractFrameDocuments,
    getState,
    uniqueSubtitles,
  } = dependencies;

  const observerFactory: {
    create: (options: HiddenFrameObservationOptions) => HiddenFrameObserver;
  } = {
    create: () => {
      throw new Error("Hidden frame observer is not ready.");
    },
  };

  const {
    openHiddenProbeFrameInTab,
    closeHiddenProbeFrameInTab,
    collectFrameDomSubtitles,
    fetchFramePageHeading,
    findLinkedVideoInFrame,
    collectDomDirectVideoInFrame,
    openAndObserveHiddenIframe,
  } = createHiddenFramePageService({
    pendingHiddenFrameReady,
    originOfUrl,
    resolveExtraSubtitle,
    isPresent,
    getTrackScan,
    createHiddenFrameObserver: (options) => observerFactory.create(options),
    incrementCheckedTopicCount,
  });

  const { finalizeHiddenFrameTopic } = createHiddenFrameFinalizer({
    resolveEmbedPlayerStream,
    collectDomDirectVideoInFrame,
    buildProbedStream,
    extractFrameDocuments,
    getTrackScan,
    storeDiscoveredTopic,
    storeDiscoveredTopicAndAdvance,
    documentsOnlyStream,
    fetchFramePageHeading,
    findLinkedVideoInFrame,
    incrementCheckedTopicCount,
    collectFrameDomSubtitles,
  });

  function nextHiddenFrameAuthorizationRuleId(): number {
    const authorizationSlot = workerRuntime.nextAuthorizationSlot;

    workerRuntime.nextAuthorizationSlot += 1;

    return (
      mediaAuthorizationRuleId + 1 + (authorizationSlot % inspectConcurrency)
    );
  }

  observerFactory.create = createHiddenFrameObserverService({
    hiddenFrameKey,
    nextAuthorizationRuleId: nextHiddenFrameAuthorizationRuleId,
    hiddenFrameProbes,
    finalizeHiddenFrameTopic,
  }).createHiddenFrameObserver;

  const {
    resolveTopicLinkedUrls: linkedTopicUrls,
    probeLinkedUrlInTempIframe: probeLinkedTemporaryIframe,
    probeLinkedUrlsInHiddenFrames: probeLinkedFrameUrls,
  } = createHiddenFrameLinkedProbe({
    originOfUrl,
    openAndObserveHiddenIframe,
    closeHiddenProbeFrameInTab,
    incrementCheckedTopicCount,
    pauseMs,
  });

  const { stepSidebarTopicsInHiddenFrame, runParallelHiddenIframeQueue } =
    createHiddenFrameTopicNavigation({
      getTrackScan,
      createHiddenFrameObserver: (options) => observerFactory.create(options),
      incrementCheckedTopicCount,
      resolveTopicLinkedUrls: linkedTopicUrls,
      probeLinkedUrlInTempIframe: probeLinkedTemporaryIframe,
      probeLinkedUrlsInHiddenFrames: probeLinkedFrameUrls,
      openAndObserveHiddenIframe,
      closeHiddenProbeFrameInTab,
      pauseMs,
      originOfUrl,
      hiddenIframeConcurrency,
    });

  const workerLifecycle = createWorkerWindowLifecycle({
    getTrackScan,
    markTrackScanReady,
    activeScanWorkerTabs,
    clearWorkerEarlyAdvance,
    getTabProbe,
  });

  const { probeTrackTopicsInTab } = createTrackTabProbe({
    getTrackScan,
    activeHeadlessProbes,
    buildProbedStream,
    resolveEmbedPlayerStream,
    incrementCheckedTopicCount,
    storeDiscoveredTopic,
    storeDiscoveredTopicAndAdvance,
    documentsOnlyStream,
    inspectConcurrency,
    mediaAuthorizationRuleId,
    workerRuntime,
    ensureMainWorldProbeInjected,
  });

  const topicOrchestration = createHiddenFrameTopicOrchestration({
    resolveTopicLinkedUrls: linkedTopicUrls,
    probeLinkedUrlInTempIframe: probeLinkedTemporaryIframe,
    probeLinkedUrlsInHiddenFrames: probeLinkedFrameUrls,
    probeTrackTopicsInTab,
    stepSidebarTopicsInHiddenFrame,
    openHiddenProbeFrameInTab,
    closeHiddenProbeFrameInTab,
    pauseMs,
  });

  const { runHiddenIframeScan } = createHiddenIframeTrackScan({
    getTrackScan,
    originOfUrl,
    partitionSameOriginTopics: dependencies.partitionSameOriginTopics,
    resolveTopicLinkedUrls: linkedTopicUrls,
    openAndObserveHiddenIframe,
    resolveFirstHiddenFrameLinkedVideo:
      topicOrchestration.resolveFirstHiddenFrameLinkedVideo,
    closeHiddenProbeFrameInTab,
    escalateHiddenTrackProbe: topicOrchestration.escalateHiddenTrackProbe,
    mergeEscalatedProbeLinks: topicOrchestration.mergeEscalatedProbeLinks,
    releaseReusableFirstFrame: topicOrchestration.releaseReusableFirstFrame,
    stepSidebarAndLinkedTopics: topicOrchestration.stepSidebarAndLinkedTopics,
    runParallelHiddenIframeQueue,
  });

  const { advanceWorkerProbe } = createWorkerTabProbe({
    activeScanWorkerTabs,
    workerTabConcurrency,
    getTabProbe,
    getTrackScan,
    clearWorkerEarlyAdvance,
    closeWorker: workerLifecycle.closeWorker,
    tryFollowLinkedVideoInWorker: workerLifecycle.tryFollowLinkedVideoInWorker,
    incrementCheckedTopicCount,
    finishWorkerTab: workerLifecycle.finishWorkerTab,
    markTrackScanReady,
    dispatchNextWorkerStep: workerLifecycle.dispatchNextWorkerStep,
    resolveExtraSubtitle,
    storeProbeSubtitles,
    extractFrameDocuments,
    storeDiscoveredTopic,
    documentsOnlyStream,
    probeTrackTopicsInTab,
    isPresent,
  });

  const { seedCurrentTopicFromTab } = createCurrentTopicSeedService({
    getState,
    resolveExtraSubtitle,
    uniqueSubtitles,
    extractFrameDocuments,
    storeDiscoveredTopic,
    storeDiscoveredTopicAndAdvance,
  });

  const headlessTrackScan = createHeadlessTrackScan({
    getTrackScan,
    seedCurrentTopicFromTab,
    probeTrackTopicsInTab,
    markTrackScanReady,
    runHiddenIframeScan,
    startMinimizedWorkerScan: workerLifecycle.startMinimizedWorkerScan,
  });

  return {
    triggerProbeNavigation: workerLifecycle.triggerProbeNavigation,
    advanceWorkerProbe,
    runHeadlessTrackScan: headlessTrackScan.runHeadlessTrackScan,
  };
}
