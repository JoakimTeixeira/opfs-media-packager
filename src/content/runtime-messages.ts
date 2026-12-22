import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";

import type {
  LinkedVideoResult,
  PageSubtitleTrack,
  PendingTrackProbe,
  RuntimeMessage,
  RuntimeMessageHandler,
  SidebarClickResult,
} from "./types.ts";

const TRACK_OUTLINE_EXPANSION_DELAY_MS = 500;
const TRACK_PROBE_ACK_TIMEOUT_MS = 500;

interface RuntimeMessageDependencies {
  readonly pendingMediaFetches: Set<string>;
  readonly pendingTrackProbes: Map<string, PendingTrackProbe>;
  readonly openHiddenProbeFrame: (probeId: string, url: string) => boolean;
  readonly navigateHiddenProbeFrame: (probeId: string, url: string) => boolean;
  readonly closeHiddenProbeFrame: (probeId: string) => void;
  readonly reportPageLocation: () => void;
  readonly expandSidebarSections: () => boolean;
  readonly reportTrackOutline: (
    force?: boolean,
  ) => Promise<unknown> | undefined;
  readonly reportTracks: (force?: boolean) => void;
  readonly reportEmbedPlayerIframes: (force?: boolean) => void;
  readonly findLinkedVideoInPage: () => LinkedVideoResult;
  readonly collectPageSubtitleTracks: () => PageSubtitleTrack[];
  readonly extractTopicCompanionDocumentsFromDom: () => TopicCompanionDocuments | null;
  readonly currentPageHeading: () => string;
  readonly clickSidebarTopic: (
    topicIndex: number | undefined,
    title?: string,
    section?: string,
  ) => Promise<SidebarClickResult>;
  readonly collectDomDirectVideoUrl: () => string;
  readonly reportDirectVideos?: (force?: boolean) => Promise<void>;
}

export function createRuntimeMessageHandlers(
  dependencies: RuntimeMessageDependencies,
): Readonly<Record<string, RuntimeMessageHandler>> {
  const {
    pendingMediaFetches,
    pendingTrackProbes,
    openHiddenProbeFrame,
    navigateHiddenProbeFrame,
    closeHiddenProbeFrame,
    reportPageLocation,
    expandSidebarSections,
    reportTrackOutline,
    reportTracks,
    reportEmbedPlayerIframes,
    findLinkedVideoInPage,
    collectPageSubtitleTracks,
    extractTopicCompanionDocumentsFromDom,
    currentPageHeading,
    clickSidebarTopic,
    collectDomDirectVideoUrl,
    reportDirectVideos,
  } = dependencies;

  const handleProbeTrackTopics = (
    message: RuntimeMessage,
    sendResponse: (response: unknown) => void,
  ): boolean => {
    const requestId = message.requestId;

    if (typeof requestId !== "string" || !Array.isArray(message.items)) {
      return false;
    }

    const ackTimer = setTimeout(() => {
      if (!pendingTrackProbes.has(requestId)) {
        return;
      }

      pendingTrackProbes.delete(requestId);
      sendResponse({ ok: false, reason: "probe-not-ready" });
    }, TRACK_PROBE_ACK_TIMEOUT_MS);

    pendingTrackProbes.set(requestId, {
      ackTimer,
      ackDone: false,
      sendResponse,
    });

    window.postMessage(
      {
        source: "opfs-media-packager",
        type: "probe-track-topics",
        requestId,
        items: message.items,
      },
      location.origin,
    );

    return true;
  };

  const handleFetchMediaFromPage = (message: RuntimeMessage): void => {
    if (
      typeof message.requestId !== "string" ||
      typeof message.url !== "string" ||
      typeof message.responseType !== "string" ||
      !["text", "bytes"].includes(message.responseType)
    ) {
      return;
    }

    pendingMediaFetches.add(message.requestId);

    window.postMessage(
      {
        source: "opfs-media-packager",
        type: "fetch-media",
        requestId: message.requestId,
        responseType: message.responseType,
        url: message.url,
      },
      location.origin,
    );
  };

  const handlers: Record<string, RuntimeMessageHandler> = {
    "collect-page-detections"(_message, sendResponse) {
      reportTracks(true);
      reportEmbedPlayerIframes(true);

      Promise.resolve(reportDirectVideos?.(true))
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
    "open-hidden-probe-frame"(message, sendResponse) {
      if (
        typeof message.probeId !== "string" ||
        typeof message.url !== "string"
      ) {
        return;
      }

      sendResponse({ ok: openHiddenProbeFrame(message.probeId, message.url) });
    },
    "navigate-hidden-probe-frame"(message, sendResponse) {
      if (
        typeof message.probeId !== "string" ||
        typeof message.url !== "string"
      ) {
        return;
      }

      sendResponse({
        ok: navigateHiddenProbeFrame(message.probeId, message.url),
      });
    },
    "close-hidden-probe-frame"(message, sendResponse) {
      if (typeof message.probeId !== "string") {
        return;
      }

      closeHiddenProbeFrame(message.probeId);
      sendResponse({ ok: true });
    },
    "collect-track-outline"(_message, sendResponse) {
      reportPageLocation();

      if (expandSidebarSections()) {
        setTimeout(
          () => reportTrackOutline(true)?.catch(() => {}),
          TRACK_OUTLINE_EXPANSION_DELAY_MS,
        );
      }

      reportTracks(true);
      reportEmbedPlayerIframes(true);

      Promise.resolve(reportTrackOutline(true)).then(
        () => sendResponse({ ok: true }),
        () => sendResponse({ ok: false }),
      );

      return true;
    },
    "probe-track-topics": handleProbeTrackTopics,
    "find-linked-video-in-page"(_message, sendResponse) {
      sendResponse(findLinkedVideoInPage());

      return false;
    },
    "collect-page-subtitles"(_message, sendResponse) {
      sendResponse({ tracks: collectPageSubtitleTracks() });

      return false;
    },
    "extract-topic-documents"(_message, sendResponse) {
      sendResponse({ documents: extractTopicCompanionDocumentsFromDom() });

      return false;
    },
    "get-page-heading"(_message, sendResponse) {
      sendResponse({ title: currentPageHeading() });

      return false;
    },
    "navigate-track-sidebar"(message, sendResponse) {
      const topicIndex =
        typeof message.topicIndex === "number" ? message.topicIndex : undefined;

      const validIndex =
        typeof topicIndex === "number" &&
        Number.isInteger(topicIndex) &&
        topicIndex >= 0;

      const topicTitle =
        typeof message.topicTitle === "string" ? message.topicTitle : "";

      const topicSection =
        typeof message.topicSection === "string" ? message.topicSection : "";

      if (!validIndex && typeof message.topicTitle !== "string") {
        return false;
      }

      clickSidebarTopic(topicIndex, topicTitle, topicSection)
        .then((result) => sendResponse(result))
        .catch(() => sendResponse({ ok: false }));

      return true;
    },
    "collect-direct-video"(_message, sendResponse) {
      sendResponse({ url: collectDomDirectVideoUrl() });

      return false;
    },
    "fetch-media-from-page": handleFetchMediaFromPage,
  };

  return Object.freeze(handlers);
}
