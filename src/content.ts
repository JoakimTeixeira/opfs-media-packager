import { createRuntimeMessageHandlers } from "./content/runtime-messages.ts";
import { createPageSubtitleService } from "./content/page-subtitles.ts";
import { createOverviewOutlineService } from "./content/overview-outline.ts";
import { createSidebarOutlineService } from "./content/sidebar-outline.ts";
import { createSidebarNavigationService } from "./content/sidebar-navigation.ts";
import { sidebarTopicButtons as collectSidebarTopicButtons } from "./content/sidebar-topic-candidates.ts";
import { createTopicDocumentDomService } from "./content/topic-document-dom.ts";
import { createTopicFileDomService } from "./content/topic-file-dom.ts";
import { createTrackOutlinePublisher } from "./content/track-outline-publisher.ts";
import { collectOffscreenOutline } from "./content/offscreen-outline-collector.ts";
import { installWindowBridge } from "./content/window-bridge.ts";
import { createHiddenProbeFrameService } from "./content/hidden-probe-frames.ts";
import {
  findTopicCommentsBoundary,
  isOutsideTopicBody,
  scorePageLinkedVideoUrl,
} from "./content/topic-body-boundary.ts";
import { createEmbeddedPlayerReporter } from "./content/embedded-player-report.ts";
import { createButtonSidebarTopics } from "./content/button-sidebar-topics.ts";
import { createTrackOutline } from "./content/course-outline.ts";
import { createPageLocationReporter } from "./content/page-location.ts";
import {
  activeTopicDialogRoot,
  activeTopicRoot,
  currentPageHeading,
  firstNonEmptyHeading,
} from "./content/page-roots.ts";
import { findLinkedVideoInRoot } from "./content/linked-video-page.ts";
import {
  ACTION_BUTTON_PATTERN,
  chapterTitle,
  cleanText,
  elementTextLines,
  fallbackSectionTitle,
  outlineTopic,
  sidebarSectionTitle,
  topicTitle,
} from "./content/topic-outline-dom.ts";
import type {
  LinkedVideoResult,
  PendingTrackProbe,
  RuntimeMessage,
} from "./content/types.ts";
import type { ExternalValue } from "./lib/security/external-values.ts";
import {
  trackRootFolderName,
  type TrackOutline,
} from "./lib/track/track-plan.ts";
import { normalizeEmbedPlayerUrl } from "./lib/media/embed-player.ts";
import {} from "./lib/subtitles/subtitle-tracks.ts";

// Detect subtitle tracks that the player declares in its DOM before the viewer
// opens the CC menu. This also runs inside player iframes.
const sentTracks = new Set<string>();
const sentEmbedUrls = new Set<string>();

const contentState = {
  lastOutlineFingerprint: "",
  lastReportedPageUrl: "",
  resourceScanFloor: 0,
};

const pendingMediaFetches = new Set<string>();
const pendingTrackProbes = new Map<string, PendingTrackProbe>();
const hiddenProbeFrames = new Map<string, HTMLIFrameElement>();
const hiddenProbePrefix = "opfs-media-packager-probe:";
const hiddenOutlinePrefix = "opfs-media-packager-outline:";
const hiddenDiagramPrefix = "opfs-media-packager-diagram-frame:";
const hiddenSlidesPrefix = "opfs-media-packager-slides-frame:";

const currentHiddenProbeId =
  globalThis.top !== globalThis.self &&
  typeof window.name === "string" &&
  window.name.startsWith(hiddenProbePrefix)
    ? window.name.slice(hiddenProbePrefix.length)
    : "";

const currentHiddenOutlineId =
  globalThis.top !== globalThis.self &&
  typeof window.name === "string" &&
  window.name.startsWith(hiddenOutlinePrefix)
    ? window.name.slice(hiddenOutlinePrefix.length)
    : "";

const currentHiddenDiagramToken =
  globalThis.top !== globalThis.self &&
  typeof window.name === "string" &&
  window.name.startsWith(hiddenDiagramPrefix)
    ? window.name
    : "";

const currentHiddenSlidesToken =
  globalThis.top !== globalThis.self &&
  typeof window.name === "string" &&
  window.name.startsWith(hiddenSlidesPrefix)
    ? window.name
    : "";

const isHiddenHelperFrame = Boolean(
  currentHiddenProbeId ||
  currentHiddenOutlineId ||
  currentHiddenDiagramToken ||
  currentHiddenSlidesToken,
);

const offscreenOutlineState: {
  inFlight: {
    readonly outline: Promise<TrackOutline | null>;
    readonly cancel: () => void;
  } | null;
  cachedUrl: string;
  cachedOutline: TrackOutline | null;
  attemptedUrls: Set<string>;
} = {
  inFlight: null,
  cachedUrl: "",
  cachedOutline: null,
  attemptedUrls: new Set<string>(),
};

function isObjectRecord(
  value: ExternalValue,
): value is Record<string, ExternalValue> {
  return Boolean(value && typeof value === "object");
}

const hiddenProbeFrameService = createHiddenProbeFrameService(
  hiddenProbeFrames,
  hiddenProbePrefix,
);

const {
  open: openHiddenProbeFrame,
  navigate: navigateHiddenProbeFrame,
  close: closeHiddenProbeFrame,
} = hiddenProbeFrameService;

installWindowBridge({
  pendingMediaFetches,
  pendingTrackProbes,
  isCurrentPageMessage: (bridgeMessage) =>
    typeof bridgeMessage.pageUrl === "string" &&
    bridgeMessage.pageUrl === location.href,
  isObjectRecord,
  isTrackOutlinePayload: (value) =>
    trackOutlinePublisher.isTrackOutlinePayload(value),
  publishTrackOutline: (outline, force) =>
    trackOutlinePublisher
      .publishTrackOutline(outline, force, contentState)
      ?.catch(() => {}),
  sendMessage: (message) => {
    chrome.runtime.sendMessage(message).catch(() => {});
  },
});

const sidebarTopicButtons = collectSidebarTopicButtons;

const buttonSidebarTopicService = createButtonSidebarTopics({
  sidebarTopicButtons,
  findActiveSidebarTopic: (sidebar, buttons) =>
    sidebarNavigationService.findActiveSidebarTopic(sidebar, buttons),
  topicTitle,
  sidebarSectionTitle,
  cleanText,
});

const buttonSidebarTopics = buttonSidebarTopicService.collect;

const sidebarOutlineService = createSidebarOutlineService({
  buttonSidebarTopics,
});

const {
  assembleTrackOutline,
  buildSidebarTrackOutline,
  expandSidebarSections,
  sidebarTrackTitle,
} = sidebarOutlineService;

const overviewOutlineService = createOverviewOutlineService({
  assembleTrackOutline,
  firstNonEmptyHeading,
  sidebarTrackTitle,
});

const { buildOverviewTrackOutline, buildSpacePostsDomOutline } =
  overviewOutlineService;

const trackOutlinePublisher = createTrackOutlinePublisher({
  hiddenFrame: isHiddenHelperFrame,
  hiddenOutlinePrefix,
  offscreenOutlineState,
  buildSidebarTrackOutline,
  sidebarTopicButtonCount: () => sidebarTopicButtons().length,
  buildOverviewTrackOutline,
  buildSpacePostsDomOutline,
  buildTrackOutline: () =>
    createTrackOutline({
      cleanText,
      chapterTitle,
      fallbackSectionTitle,
      outlineTopic,
      topicTitle,
      trackRootFolderName,
    }),
  sendTrackOutline: (outline) =>
    chrome.runtime.sendMessage({
      type: "track-outline",
      outline,
      pageUrl: location.href,
    }),
});

const pageLocationReporter = createPageLocationReporter({
  hiddenHelperFrame: isHiddenHelperFrame,
  state: contentState,
  sentTracks,
  sentEmbedUrls,
  offscreenOutlineState,
  reportTrackOutline: (force) => reportTrackOutline(force),
  sendPageLocation: (pageUrl) => {
    chrome.runtime
      .sendMessage({ type: "page-location", url: pageUrl })
      .catch(() => {});
  },
});

const { reportPageLocation, resetSubtitleTrackingForNavigation } =
  pageLocationReporter;

const sidebarNavigationService = createSidebarNavigationService({
  resetSubtitleTrackingForNavigation,
  expandSidebarSections,
});

const { clickSidebarTopic } = sidebarNavigationService;

const topicFileDomService = createTopicFileDomService({ isOutsideTopicBody });

const { resolveDomElementUrl } = topicFileDomService;

const { collectDomDirectVideoUrl, extractTopicCompanionDocumentsFromDom } =
  createTopicDocumentDomService({
    fileService: topicFileDomService,
    activeTopicDialogRoot,
    activeTopicRoot,
    currentPageHeading,
    findTopicCommentsBoundary,
    isOutsideTopicBody,
    pageUrl: () => location.href,
  });

function findLinkedVideoInPage(): LinkedVideoResult {
  const root = activeTopicRoot();

  return findLinkedVideoInRoot(
    root,
    root ? findTopicCommentsBoundary(root) : null,
    location.href,
    {
      actionButtonPattern: ACTION_BUTTON_PATTERN,
      cleanText,
      elementTextLines,
      isOutsideTopicBody,
      scorePageLinkedVideoUrl,
    },
  );
}

/** Reports the track tree in DOM order; the worker probes stream capability. */
const reportTrackOutline = (
  force = false,
): Promise<ExternalValue> | undefined =>
  trackOutlinePublisher.reportTrackOutline(force, contentState);

const pageSubtitleService = createPageSubtitleService({
  resourceScanFloor: () => contentState.resourceScanFloor,
  sentTracks,
  hiddenOutlineId: () => currentHiddenOutlineId,
  pageUrl: () => location.href,
  sendMessage: (message) =>
    chrome.runtime.sendMessage(message).then(() => undefined),
});

const { collectPageSubtitleTracks, reportTracks } = pageSubtitleService;

const runtimeMessageHandlers = createRuntimeMessageHandlers({
  pendingMediaFetches,
  pendingTrackProbes,
  openHiddenProbeFrame,
  navigateHiddenProbeFrame,
  closeHiddenProbeFrame,
  reportPageLocation,
  expandSidebarSections,
  reportTrackOutline,
  reportTracks,
  reportEmbedPlayerIframes: (force) => embeddedPlayerReporter.report(force),
  findLinkedVideoInPage,
  collectPageSubtitleTracks,
  extractTopicCompanionDocumentsFromDom,
  currentPageHeading,
  clickSidebarTopic,
  collectDomDirectVideoUrl,
});

chrome.runtime.onMessage.addListener(
  (rawMessage: ExternalValue, _sender, sendResponse) => {
    const message: RuntimeMessage | null = isObjectRecord(rawMessage)
      ? rawMessage
      : null;

    const handler =
      typeof message?.type === "string" &&
      Object.hasOwn(runtimeMessageHandlers, message.type)
        ? runtimeMessageHandlers[message.type]
        : null;

    return handler && message ? handler(message, sendResponse) : undefined;
  },
);

if (currentHiddenOutlineId) {
  collectOffscreenOutline(
    currentHiddenOutlineId,
    expandSidebarSections,
    buildSidebarTrackOutline,
  );
}

if (currentHiddenProbeId) {
  chrome.runtime
    .sendMessage({
      type: "hidden-probe-frame-ready",
      probeId: currentHiddenProbeId,
    })
    .catch(() => {});
}

if (currentHiddenDiagramToken) {
  chrome.runtime
    .sendMessage({
      type: "diagram-frame-ready",
      token: currentHiddenDiagramToken,
    })
    .catch(() => {});
}

if (currentHiddenSlidesToken) {
  chrome.runtime
    .sendMessage({
      type: "slides-frame-ready",
      token: currentHiddenSlidesToken,
    })
    .catch(() => {});
}

const embeddedPlayerReporter = createEmbeddedPlayerReporter({
  hiddenOutlineFrame: Boolean(currentHiddenOutlineId),
  sentEmbedUrls,
  activeTopicRoot,
  findCommentsBoundary: findTopicCommentsBoundary,
  isOutsideTopicBody,
  resolveElementUrl: resolveDomElementUrl,
  normalizeEmbedUrl: normalizeEmbedPlayerUrl,
  sendStream: (embedUrl, sourceUrl) => {
    chrome.runtime
      .sendMessage({
        type: "page-track-stream",
        stream: { url: "", mediaUrl: "", embedUrl, sourceUrl },
      })
      .catch(() => {});
  },
});

if (
  !currentHiddenOutlineId &&
  !currentHiddenDiagramToken &&
  !currentHiddenSlidesToken
) {
  const syncPageDetections = (): void => {
    reportPageLocation();
    reportTracks();
    embeddedPlayerReporter.report();
    reportTrackOutline()?.catch(() => {});
  };

  syncPageDetections();
  globalThis.addEventListener("popstate", syncPageDetections);
  globalThis.addEventListener("hashchange", syncPageDetections);

  new MutationObserver(syncPageDetections).observe(
    document.documentElement || document,
    {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "srclang", "lang", "label"],
    },
  );
}
