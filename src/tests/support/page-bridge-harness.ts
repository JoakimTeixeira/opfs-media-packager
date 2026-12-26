import { vi } from "vitest";
import { createPageTrackMessages } from "../../page-track-probe/page-track-messages.ts";
import { installPageRuntimeMessageHandler } from "../../page-track-probe/runtime-message-handler.ts";
import { isObjectRecord } from "../../page-track-probe/link-extraction.ts";
import { installWindowBridge } from "../../content/window-bridge.ts";
import { createRuntimeMessageHandlers } from "../../content/runtime-messages.ts";
import type {
  PendingTrackProbe,
  WindowBridgeMessage,
} from "../../content/types.ts";
import { createTrackProbeMessageHandlers } from "../../background/track-probe-message-handlers.ts";
import { createFrameDocumentMessageHandlers } from "../../background/frame-document-message-handlers.ts";
import { createTrackDownloadMessageHandlers } from "../../background/track-download-message-handlers.ts";
import {
  createExportFrameService,
  DIAGRAM_FRAME_PREFIX,
  SLIDES_FRAME_PREFIX,
} from "../../background/export-frame-service.ts";
import {
  createAsyncExportHandler,
  errorMessage,
  hiddenFrameKey,
  originOfUrl,
  resolveActiveHeadlessProbe,
} from "../../background/background-helpers.ts";
import { mergeTrackDownloadPreferences } from "../../background/track-download-preference-update.ts";
import { base64FromBytes } from "../../background-media.ts";
import type {
  ActiveHeadlessProbe,
  HiddenFrameProbe,
  PendingHiddenFrame,
  RuntimeMessageHandler,
  TabDetectionState,
} from "../../background/types.ts";
import type {
  ObservedState,
  PageMediaResponse,
  ProbeTopicInput,
} from "../../page-track-probe/types.ts";
import type { ExternalRecord } from "../../lib/security/external-values.ts";
import {
  TEST_EXTENSION_ID,
  TEST_EXTENSION_ORIGIN,
} from "./runtime-router-harness.ts";

interface HappyDomWindow extends Window {
  readonly happyDOM?: {
    readonly setURL: (url: string) => void;
  };
}

export function setHappyDomUrl(url: string): void {
  (window as HappyDomWindow).happyDOM?.setURL(url);
}

export function installMessageListenerTracker(): () => void {
  const originalAddEventListener = window.addEventListener.bind(window);
  const trackedListeners: EventListenerOrEventListenerObject[] = [];

  vi.spyOn(window, "addEventListener").mockImplementation(
    (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      if (type === "message") {
        trackedListeners.push(listener);
      }

      originalAddEventListener(type, listener, options);
    },
  );

  return () => {
    for (const listener of trackedListeners.splice(0)) {
      window.removeEventListener("message", listener);
    }
  };
}

export function stubPostMessageBridge(): void {
  vi.spyOn(window, "postMessage").mockImplementation(
    (data: unknown, targetOrigin?: string | WindowPostMessageOptions) => {
      const origin =
        typeof targetOrigin === "string" ? targetOrigin : location.origin;

      if (origin !== "*" && origin !== location.origin) {
        return;
      }

      window.dispatchEvent(
        new MessageEvent("message", {
          origin: location.origin,
          source: window,
          data,
        }),
      );
    },
  );
}

interface BridgeProtocolHarnessOptions {
  readonly tabId: number;
  readonly frameId: number;
  readonly tabUrl: string;
  readonly fetchMediaFromPage?: (
    url: string,
    responseType: "text" | "bytes",
  ) => Promise<PageMediaResponse>;
  readonly handleBatchProbe?: (
    requestId: string,
    items: readonly ProbeTopicInput[],
  ) => Promise<void>;
  readonly reportDirectVideos?: (force?: boolean) => Promise<void>;
}

export function createBridgeProtocolHarness(
  options: BridgeProtocolHarnessOptions,
) {
  const tabUrls = new Map<number, string>([[options.tabId, options.tabUrl]]);
  const hiddenFrameProbes = new Map<string, HiddenFrameProbe>();
  const pendingHiddenFrameReady = new Map<string, PendingHiddenFrame>();
  const activeHeadlessProbes = new Map<string, ActiveHeadlessProbe>();
  const pendingMediaFetches = new Set<string>();
  const pendingTrackProbes = new Map<string, PendingTrackProbe>();
  const tabStates = new Map<number, TabDetectionState>();

  const recordTrackStream = vi.fn(async () => {});
  const recordPageDirectVideo = vi.fn(async () => {});
  const recordPageSubtitles = vi.fn(async () => {});
  const reportTracks = vi.fn();
  const reportEmbedPlayerIframes = vi.fn();
  const executeScript = vi.fn(async () => [{ result: null }] as unknown[]);

  const exportFrameService = createExportFrameService(TEST_EXTENSION_ORIGIN);

  vi.stubGlobal("chrome", {
    runtime: { id: TEST_EXTENSION_ID },
    tabs: {
      get: async (tabId: number) => ({
        id: tabId,
        url: tabUrls.get(tabId) || "",
      }),
    },
    scripting: { executeScript },
  });

  const trackProbeHandlers = createTrackProbeMessageHandlers({
    hiddenFrameProbes,
    hiddenFrameKey,
    recordTrackStream,
    recordPageDirectVideo,
    resolveActiveHeadlessProbe: (message, sender) =>
      resolveActiveHeadlessProbe(activeHeadlessProbes, message, sender),
  });

  const frameDocumentHandlers = createFrameDocumentMessageHandlers({
    hiddenFrameProbes,
    hiddenFrameKey,
    recordPageSubtitles,
    pendingHiddenFrameReady,
    originOfUrl,
    handleExportFrameReady: exportFrameService.handleExportFrameReady,
    diagramFramePrefix: DIAGRAM_FRAME_PREFIX,
    slidesFramePrefix: SLIDES_FRAME_PREFIX,
    enqueueDetection: (task) => task(),
    synchronizePageState: async (tabId, pageUrl) =>
      tabStates.get(tabId) || { pageUrl, streams: [], subtitles: [] },
    setState: async (tabId, nextState) => {
      tabStates.set(tabId, nextState);
    },
  });

  const trackDownloadHandlers = createTrackDownloadMessageHandlers({
    handleOpenTrackDownload: () => false,
    handleAsyncExport: createAsyncExportHandler(errorMessage),
    exportExcalidrawSvg: exportFrameService.exportExcalidrawSvg,
    exportSlidesToPdf: exportFrameService.exportSlidesToPdf,
    mergeTrackDownloadPreferences,
  });

  const backgroundHandlers: Readonly<Record<string, RuntimeMessageHandler>> = {
    ...trackProbeHandlers,
    ...frameDocumentHandlers,
    ...trackDownloadHandlers,
  };

  const sentRuntimeMessages: ExternalRecord[] = [];
  const backgroundResponses: unknown[] = [];

  const dispatchToBackground = (
    message: ExternalRecord,
    senderOverride: Partial<chrome.runtime.MessageSender> = {},
  ): Promise<unknown> =>
    new Promise((resolve) => {
      const handler =
        typeof message.type === "string"
          ? backgroundHandlers[message.type]
          : undefined;

      if (!handler) {
        resolve(undefined);

        return;
      }

      const sender: chrome.runtime.MessageSender = {
        id: TEST_EXTENSION_ID,
        frameId: options.frameId,
        url: location.href,
        tab: { id: options.tabId } as chrome.tabs.Tab,
        ...senderOverride,
      };

      const state = { resolved: false };

      const result = handler(message, sender, (response?: unknown) => {
        state.resolved = true;
        backgroundResponses.push(response);
        resolve(response);
      });

      if (result !== true && !state.resolved) {
        resolve(undefined);
      }
    });

  installWindowBridge({
    pendingMediaFetches,
    pendingTrackProbes,
    isCurrentPageMessage: (message: WindowBridgeMessage) =>
      message.pageUrl === location.href,
    isObjectRecord,
    isTrackOutlinePayload: (value): value is never =>
      Boolean(isObjectRecord(value)),
    publishTrackOutline: vi.fn(),
    sendMessage: (message) => {
      sentRuntimeMessages.push(message);
      void dispatchToBackground(message);
    },
  });

  const observedState: ObservedState = {
    apiTrackTemplate: null,
    genericTopicTemplate: null,
    spaceId: "",
    publishedSpaceOutlineFingerprint: "",
    scannedDomProps: false,
    scannedPerformanceResources: false,
    defaultApiEndpointFailed: false,
  };

  installPageRuntimeMessageHandler({
    observedState,
    cachedSpaceOutlinesBySlug: new Map(),
    currentSpaceSlugFromLocation: () => "",
    publishTrackOutlineIfChanged: vi.fn(),
    loadRemainingSpacePostsPages: async () => {},
    handleBatchProbe: options.handleBatchProbe || (async () => {}),
    fetchMediaFromPage:
      options.fetchMediaFromPage || (async () => ({ status: 200, body: "ok" })),
  });

  const contentRuntimeHandlers = createRuntimeMessageHandlers({
    pendingMediaFetches,
    pendingTrackProbes,
    openHiddenProbeFrame: () => false,
    navigateHiddenProbeFrame: () => false,
    closeHiddenProbeFrame: () => {},
    reportPageLocation: () => {},
    expandSidebarSections: () => false,
    reportTrackOutline: () => Promise.resolve(),
    reportTracks,
    reportEmbedPlayerIframes,
    findLinkedVideoInPage: () => ({ ok: false }),
    collectPageSubtitleTracks: () => [],
    extractTopicCompanionDocumentsFromDom: () => null,
    currentPageHeading: () => "Topic Heading",
    clickSidebarTopic: async () => ({ ok: false }),
    collectDomDirectVideoUrl: () => "",
    reportDirectVideos: options.reportDirectVideos,
  });

  return {
    pageTrackMessages: createPageTrackMessages(),
    contentRuntimeHandlers,
    dispatchToBackground,
    tabUrls,
    tabStates,
    hiddenFrameProbes,
    activeHeadlessProbes,
    pendingMediaFetches,
    pendingTrackProbes,
    sentRuntimeMessages,
    backgroundResponses,
    recordTrackStream,
    recordPageDirectVideo,
    recordPageSubtitles,
    reportTracks,
    reportEmbedPlayerIframes,
    executeScript,
  };
}

export function dispatchBridgeWindowMessage(
  data: ExternalRecord,
  override: Partial<MessageEventInit> = {},
): void {
  window.dispatchEvent(
    new MessageEvent("message", {
      origin: location.origin,
      source: window,
      data: { source: "opfs-media-packager", ...data },
      ...override,
    }),
  );
}

export function dispatchSpoofedBridgeMessages(): void {
  const fetchPayload = {
    type: "fetch-media-result",
    requestId: "spoofed-fetch",
    response: { status: 200, body: "pwned" },
  };

  dispatchBridgeWindowMessage(fetchPayload, {
    origin: "https://attacker.example",
  });

  dispatchBridgeWindowMessage(fetchPayload, { source: {} as Window });
  dispatchBridgeWindowMessage({ ...fetchPayload, source: "untrusted-source" });

  dispatchBridgeWindowMessage({
    type: "track-stream",
    pageUrl: "https://training.example/courses/systems/stale",
    stream: { url: "https://media.example/stale.m3u8" },
  });

  dispatchBridgeWindowMessage({
    type: "page-subtitle-tracks",
    pageUrl: "https://training.example/courses/systems/stale",
    tracks: [{ url: "https://media.example/en.vtt", language: "en" }],
  });
}

export function createSampleJpegDataUrl(width = 1440, height = 810): string {
  const bytes = Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x03,
    0x01,
    0x11,
    0x00,
    0x02,
    0x11,
    0x00,
    0x03,
    0x11,
    0x00,
    0xff,
    0xd9,
  ]);

  return `data:image/jpeg;base64,${base64FromBytes(bytes)}`;
}
