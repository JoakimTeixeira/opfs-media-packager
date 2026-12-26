import { vi, type Mock } from "vitest";
import { registerRuntimeMessageRouter } from "../../background/runtime-message-router.ts";
import { createDownloadRequestHandlers } from "../../background/download-request-message-handlers.ts";
import { createTrackScanMessageHandlers } from "../../background/track-scan-message-handlers.ts";
import { createTrackDownloadMessageHandlers } from "../../background/track-download-message-handlers.ts";
import { createTrackProbeMessageHandlers } from "../../background/track-probe-message-handlers.ts";
import { createTrackScanStore } from "../../background/track-scan-store.ts";
import { createOpenTrackDownloadHandler } from "../../background/open-track-download-handler.ts";
import { mergeTrackDownloadPreferences } from "../../background/track-download-preference-update.ts";
import {
  createAsyncExportHandler,
  errorMessage,
  hiddenFrameKey,
  originOfUrl,
  topicsFromOutline,
} from "../../background/background-helpers.ts";
import { outlineKey } from "../../background/session-keys.ts";
import { createMediaAuthorizationService } from "../../background/media-authorization.ts";
import { validTabId } from "../../lib/security/security.ts";
import type {
  ActiveHeadlessProbe,
  HiddenFrameProbe,
  RuntimeMessageHandler,
  TabDetectionState,
} from "../../background/types.ts";
import type { ExternalRecord } from "../../lib/security/external-values.ts";

export const TEST_EXTENSION_ID = "testextensionidabcdefghijklmnop";
export const TEST_EXTENSION_ORIGIN = `chrome-extension://${TEST_EXTENSION_ID}/`;

export const EXTENSION_ONLY_MESSAGE_TYPES = [
  "list-detections",
  "clear-detections",
  "open-download",
  "authorize-download-media",
  "register-download-target",
  "release-download-target",
  "take-download-request",
  "fetch-source-media",
  "start-track-scan",
  "get-track-scan",
  "open-track-download",
  "take-track-download",
  "refresh-embed-stream",
  "complete-track-download-topic",
  "update-track-download-preferences",
  "set-download-tab-keepalive",
  "export-diagram-svg",
  "export-slides-pdf",
] as const;

type RuntimeListener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => boolean | undefined;

interface SessionStorageHarness {
  readonly data: Map<string, unknown>;
  readonly get: (keys: string | string[] | null) => Promise<ExternalRecord>;
  readonly set: (items: ExternalRecord) => Promise<void>;
  readonly remove: (keys: string | string[]) => Promise<void>;
}

export function createSessionStorageHarness(): SessionStorageHarness {
  const data = new Map<string, unknown>();

  const get = async (
    keys: string | string[] | null,
  ): Promise<ExternalRecord> => {
    if (keys === null) {
      return Object.fromEntries(data.entries());
    }

    const list = Array.isArray(keys) ? keys : [keys];

    return Object.fromEntries(
      list.filter((key) => data.has(key)).map((key) => [key, data.get(key)]),
    );
  };

  const set = async (items: ExternalRecord): Promise<void> => {
    for (const [key, value] of Object.entries(items)) {
      data.set(key, value);
    }
  };

  const remove = async (keys: string | string[]): Promise<void> => {
    const list = Array.isArray(keys) ? keys : [keys];

    for (const key of list) {
      data.delete(key);
    }
  };

  return { data, get, set, remove };
}

interface RouterTestContext {
  readonly sessionStorage: SessionStorageHarness;
  readonly authorizeDownloadMedia: Mock<
    (download: {
      readonly url: string;
      readonly sourceUrl?: string;
    }) => Promise<void>
  >;
  readonly runHeadlessTrackScan: Mock<
    (scanId: string, sourceTabId: number | null) => Promise<void>
  >;
  readonly recordPageDirectVideo: Mock<
    (tabId: number, pageUrl: string, url: string) => Promise<void>
  >;
  readonly synchronizePageState: Mock<
    (tabId: number, pageUrl: string) => Promise<TabDetectionState>
  >;
  readonly tabsUpdate: Mock<
    (
      tabId: number,
      updateProperties: chrome.tabs.UpdateProperties,
    ) => Promise<chrome.tabs.Tab>
  >;
  readonly tabsCreate: Mock<
    (createProperties: chrome.tabs.CreateProperties) => Promise<chrome.tabs.Tab>
  >;
  readonly tabUrls: Map<number, string>;
  readonly dispatch: (
    rawMessage: unknown,
    sender?: chrome.runtime.MessageSender,
  ) => Promise<{ readonly responded: boolean; readonly response: unknown }>;
}

export function createRealRouterContext(): RouterTestContext {
  const listeners: RuntimeListener[] = [];
  const sessionStorage = createSessionStorageHarness();
  const tabUrls = new Map<number, string>();
  const hiddenFrameProbes = new Map<string, HiddenFrameProbe>();
  const pendingDownloadTargets = new Map<string, string>();
  const trackScanStore = createTrackScanStore();

  const authorizeDownloadMedia = vi.fn(async () => {});
  const runHeadlessTrackScan = vi.fn(async () => {});
  const recordPageDirectVideo = vi.fn(async () => {});
  const tabsUpdate = vi.fn(async () => ({}) as chrome.tabs.Tab);
  const tabsCreate = vi.fn(async () => ({ id: 99 }) as chrome.tabs.Tab);

  const synchronizePageState = vi.fn(
    async (_tabId: number, pageUrl: string): Promise<TabDetectionState> => ({
      pageUrl,
      streams: [],
      subtitles: [],
    }),
  );

  vi.stubGlobal("chrome", {
    runtime: {
      id: TEST_EXTENSION_ID,
      getURL: (path: string) => `${TEST_EXTENSION_ORIGIN}${path}`,
      onMessage: {
        addListener: (listener: RuntimeListener) => {
          listeners.push(listener);
        },
      },
    },
    tabs: {
      get: async (tabId: number) => {
        const url = tabUrls.get(tabId);

        if (url === undefined) {
          throw new Error(`Missing tab ${tabId}`);
        }

        return { id: tabId, url } as chrome.tabs.Tab;
      },
      update: tabsUpdate,
      create: tabsCreate,
    },
    storage: {
      session: {
        get: sessionStorage.get,
        set: sessionStorage.set,
        remove: sessionStorage.remove,
      },
    },
  });

  const { isAllowedDownloadTargetUrl, isSafeDownloadTarget } =
    createMediaAuthorizationService(910001);

  const downloadRequests = createDownloadRequestHandlers({
    isAllowedDownloadTargetUrl,
    isSafeDownloadTarget,
    pendingDownloadTargets,
    extensionOrigin: TEST_EXTENSION_ORIGIN,
    authorizeDownloadMedia,
    validTabId,
    fetchFromTrackPage: vi.fn(async () => ({ status: 200, body: "" })),
    errorMessage,
    handlePageMediaResult: vi.fn(() => false),
  });

  const trackScans = createTrackScanMessageHandlers({
    originOfUrl,
    outlineKey,
    enqueueDetection: (task) => task(),
    synchronizePageState,
    setTrackScan: trackScanStore.setTrackScan,
    getTrackScan: trackScanStore.getTrackScan,
    runHeadlessTrackScan,
    errorMessage,
  });

  const { handleOpenTrackDownload } = createOpenTrackDownloadHandler({
    getTrackScan: trackScanStore.getTrackScan,
    errorMessage,
  });

  const trackDownloads = createTrackDownloadMessageHandlers({
    handleOpenTrackDownload,
    handleAsyncExport: createAsyncExportHandler(errorMessage),
    exportExcalidrawSvg: vi.fn(async () => ({ ok: false, error: "unused" })),
    exportSlidesToPdf: vi.fn(async () => ({ ok: false, error: "unused" })),
    mergeTrackDownloadPreferences,
  });

  const trackProbes = createTrackProbeMessageHandlers({
    hiddenFrameProbes,
    hiddenFrameKey,
    recordTrackStream: vi.fn(async () => {}),
    recordPageDirectVideo,
    resolveActiveHeadlessProbe: (): ActiveHeadlessProbe | null => null,
  });

  registerRuntimeMessageRouter({
    detection: {
      "list-detections": (_message, _sender, sendResponse) => {
        sendResponse({ streams: [] });

        return false;
      },
      "clear-detections": (_message, _sender, sendResponse) => {
        sendResponse({ ok: true });

        return false;
      },
    },
    downloadRequests,
    frameDocuments: {},
    trackProbes,
    trackScans,
    trackDownloads,
    extensionOrigin: TEST_EXTENSION_ORIGIN,
    authorizeDownloadMedia,
  });

  const dispatch = (
    rawMessage: unknown,
    sender: chrome.runtime.MessageSender = {},
  ): Promise<{ readonly responded: boolean; readonly response: unknown }> =>
    new Promise((resolve) => {
      const listener = listeners[0];
      const state = { responded: false, response: undefined as unknown };

      const result = listener(rawMessage, sender, (payload?: unknown) => {
        state.responded = true;
        state.response = payload;
        resolve({ responded: true, response: payload });
      });

      if (result !== true) {
        resolve({ responded: state.responded, response: state.response });
      }
    });

  return {
    sessionStorage,
    authorizeDownloadMedia,
    runHeadlessTrackScan,
    recordPageDirectVideo,
    synchronizePageState,
    tabsUpdate,
    tabsCreate,
    tabUrls,
    dispatch,
  };
}

export function createStubHandlerRecord(types: readonly string[]): {
  readonly handlers: Readonly<Record<string, RuntimeMessageHandler>>;
  readonly spy: Mock<RuntimeMessageHandler>;
} {
  const spy = vi.fn(
    (
      message: ExternalRecord,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response?: unknown) => void,
    ) => {
      sendResponse({ dispatched: message.type });

      return false;
    },
  );

  const handlers = Object.fromEntries(
    types.map((messageType) => [messageType, spy]),
  );

  return { handlers, spy };
}

export function buildValidTrackOutline() {
  return {
    title: "Systems Track",
    pageUrl: "https://training.example/courses/systems",
    topics: topicsFromOutline({
      topics: [
        {
          id: "topic-1",
          url: "https://training.example/courses/systems/1",
          fileTitle: "01. Intro",
          folderPath: ["Module 1"],
        },
        {
          id: "topic-2",
          url: "https://training.example/courses/systems/2",
          fileTitle: "02. Contracts",
          folderPath: ["Module 1"],
        },
      ],
    }),
  };
}
