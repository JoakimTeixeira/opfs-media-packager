import { vi, type Mock } from "vitest";
import { createDownloadRequestHandlers } from "../../background/download-request-message-handlers.ts";
import { createTrackScanMessageHandlers } from "../../background/track-scan-message-handlers.ts";
import { createTrackDownloadMessageHandlers } from "../../background/track-download-message-handlers.ts";
import { createOpenTrackDownloadHandler } from "../../background/open-track-download-handler.ts";
import { createTrackScanStore } from "../../background/track-scan-store.ts";
import { mergeTrackDownloadPreferences } from "../../background/track-download-preference-update.ts";
import {
  createAsyncExportHandler,
  errorMessage,
  originOfUrl,
} from "../../background/background-helpers.ts";
import { outlineKey } from "../../background/session-keys.ts";
import { createMediaAuthorizationService } from "../../background/media-authorization.ts";
import { validTabId } from "../../lib/security/security.ts";
import { parseHlsManifest } from "../../hls-parser.ts";
import type { initializeDownloadRequestHandoffs } from "../../app/download-request-handoff.ts";
import { emptyTopicCompanionDocuments } from "../../lib/materials/topic-assets.ts";
import type {
  RuntimeMessageHandler,
  TabDetectionState,
  TrackScan,
} from "../../background/types.ts";
import type { ExternalRecord } from "../../lib/security/external-values.ts";
import {
  createSessionStorageHarness,
  TEST_EXTENSION_ID,
  TEST_EXTENSION_ORIGIN,
} from "./runtime-router-harness.ts";

type HandoffDependencies = Parameters<
  typeof initializeDownloadRequestHandoffs
>[0];

export function createSelectOption(
  value: string,
  label = value,
): HTMLOptionElement {
  const option = document.createElement("option");

  option.value = value;
  option.textContent = label;

  return option;
}

export function createPopupStreamControls(
  selectedMode: "all" | "videos" | "documents",
  outputValue: "mp4" | "mkv",
  concurrencyValue: string,
  subtitleValue: string,
  qualityIndexValue = "0",
) {
  const button = document.createElement("button");
  const downloadMode = document.createElement("select");
  const quality = document.createElement("select");
  const subtitle = document.createElement("select");
  const output = document.createElement("select");
  const concurrency = document.createElement("select");

  downloadMode.append(createSelectOption(selectedMode));
  downloadMode.value = selectedMode;
  quality.append(createSelectOption(qualityIndexValue, "Quality"));
  quality.value = qualityIndexValue;
  subtitle.append(createSelectOption(subtitleValue, "Subtitle"));
  subtitle.value = subtitleValue;
  output.append(createSelectOption(outputValue));
  output.value = outputValue;
  concurrency.append(createSelectOption(concurrencyValue));
  concurrency.value = concurrencyValue;

  return {
    button,
    downloadMode,
    quality,
    subtitle,
    output,
    concurrency,
  };
}

export function createHandoffDependencies(ids: {
  readonly downloadRequestId: string | null;
  readonly trackDownloadId: string | null;
}): HandoffDependencies {
  const master = parseHlsManifest(
    "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=1280x720\n720p.m3u8",
    "https://media.example/master.m3u8",
  );

  if (master.type !== "master") {
    throw new Error("Expected master manifest");
  }

  return {
    appState: {
      activeTrackDownload: null,
      trackCompletedIndices: new Set(),
      trackDownloadedDocumentsByKey: new Map(),
      sourceTabId: null,
      sourcePageUrl: "",
      selectedQualityManifestUrl: null,
      selectedSubtitleTrack: null,
      singleDownloadDocuments: null,
      autoStart: false,
    },
    elements: {
      downloadCard: document.createElement("section"),
      videoTitle: document.createElement("h1"),
      sourceHost: document.createElement("span"),
      container: document.createElement("select"),
      concurrency: document.createElement("select"),
      filename: document.createElement("input"),
      subtitleNote: document.createElement("p"),
      manifestUrl: document.createElement("input"),
      trackDownloadNote: document.createElement("p"),
    },
    downloadRequestId: ids.downloadRequestId,
    trackDownloadId: ids.trackDownloadId,
    preferencesReady: Promise.resolve(),
    downloadSubfolderReady: Promise.resolve(),
    runSingleDocumentsHandoff: vi.fn(async () => {}),
    analyze: vi.fn(async () => {}),
    applyQualityChoices: vi.fn(),
    suppliedQualityChoices: (choices) => ({
      type: "master",
      qualityOptions: choices.map((choice) => ({
        uri: choice.url,
        label: choice.label,
        bandwidth: 1200000,
        codecs: "avc1.4d401f",
        ...(choice.audioUri ? { audioUri: choice.audioUri } : {}),
      })),
    }),
    startDownload: vi.fn(async () => "completed" as const),
    runTrackDownloads: vi.fn(async () => {}),
    renderTrackResourceProgress: vi.fn(),
    setTrackResourceProgress: vi.fn(),
    setStatus: vi.fn(),
    setFailure: vi.fn(),
    updateOutputNote: vi.fn(),
  };
}

interface HandoffBackendHarness {
  readonly sessionStorage: ReturnType<typeof createSessionStorageHarness>;
  readonly localStorage: ReturnType<typeof createSessionStorageHarness>;
  readonly tabsCreate: Mock<
    (createProperties: chrome.tabs.CreateProperties) => Promise<chrome.tabs.Tab>
  >;
  readonly sendRuntimeMessage: (message: ExternalRecord) => Promise<unknown>;
  readonly trackScanStore: ReturnType<typeof createTrackScanStore>;
}

export function createHandoffBackendHarness(): HandoffBackendHarness {
  const sessionStorage = createSessionStorageHarness();
  const localStorage = createSessionStorageHarness();
  const tabsCreate = vi.fn(async () => ({ id: 42 }) as chrome.tabs.Tab);
  const trackScanStore = createTrackScanStore();

  vi.stubGlobal("chrome", {
    runtime: {
      id: TEST_EXTENSION_ID,
      getURL: (path: string) => `${TEST_EXTENSION_ORIGIN}${path}`,
      sendMessage: (message: ExternalRecord) => sendRuntimeMessage(message),
    },
    tabs: { create: tabsCreate },
    storage: {
      session: {
        get: sessionStorage.get,
        set: sessionStorage.set,
        remove: sessionStorage.remove,
      },
      local: {
        get: async (defaults: ExternalRecord | string | string[] | null) => {
          if (
            defaults !== null &&
            typeof defaults === "object" &&
            !Array.isArray(defaults)
          ) {
            const stored = await localStorage.get(Object.keys(defaults));

            return { ...defaults, ...stored };
          }

          return localStorage.get(defaults);
        },
        set: localStorage.set,
      },
    },
  });

  const { isAllowedDownloadTargetUrl, isSafeDownloadTarget } =
    createMediaAuthorizationService(910001);

  const downloadRequests = createDownloadRequestHandlers({
    isAllowedDownloadTargetUrl,
    isSafeDownloadTarget,
    pendingDownloadTargets: new Map(),
    extensionOrigin: TEST_EXTENSION_ORIGIN,
    authorizeDownloadMedia: vi.fn(async () => {}),
    validTabId,
    fetchFromTrackPage: vi.fn(async () => ({ status: 200, body: "" })),
    errorMessage,
    handlePageMediaResult: vi.fn(() => false),
  });

  const trackScans = createTrackScanMessageHandlers({
    originOfUrl,
    outlineKey,
    enqueueDetection: (task) => task(),
    synchronizePageState: async (
      _tabId: number,
      pageUrl: string,
    ): Promise<TabDetectionState> => ({
      pageUrl,
      streams: [],
      subtitles: [],
    }),
    setTrackScan: trackScanStore.setTrackScan,
    getTrackScan: trackScanStore.getTrackScan,
    runHeadlessTrackScan: vi.fn(async () => {}),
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

  const handlers: Readonly<Record<string, RuntimeMessageHandler>> = {
    ...downloadRequests,
    ...trackScans,
    ...trackDownloads,
  };

  const sendRuntimeMessage = (message: ExternalRecord): Promise<unknown> =>
    new Promise((resolve) => {
      const handler =
        typeof message.type === "string" ? handlers[message.type] : undefined;

      if (!handler) {
        resolve(undefined);

        return;
      }

      handler(
        message,
        {
          id: TEST_EXTENSION_ID,
          url: `${TEST_EXTENSION_ORIGIN}src/popup.html`,
        },
        resolve,
      );
    });

  return {
    sessionStorage,
    localStorage,
    tabsCreate,
    sendRuntimeMessage,
    trackScanStore,
  };
}

export function buildContractTrackScan(scanId: string): TrackScan {
  return {
    id: scanId,
    title: "Architecture Track",
    status: "ready",
    nextTopicIndex: 2,
    currentTopicIndex: null,
    sourceTabId: 31,
    trackUrl: "https://training.example/courses/architecture",
    startedAt: 1_700_000_000_000,
    topics: [
      {
        id: "topic-0",
        url: "https://training.example/courses/architecture/0",
        fileTitle: "01. Boundaries",
        folderPath: ["Section 1"],
      },
      {
        id: "topic-1",
        url: "https://training.example/courses/architecture/1",
        fileTitle: "02. Schemas",
        folderPath: ["Section 1"],
      },
    ],
    discovered: [
      {
        topicIndex: 0,
        key: "topic-0-key",
        title: "01. Boundaries",
        url: "https://media.example/topic0.m3u8",
        host: "media.example",
        sourceUrl: "https://training.example/courses/architecture/0",
        kind: "master",
        detectedAt: 1_700_000_000_100,
        folderPath: ["Section 1"],
        qualityOptions: [
          { url: "https://media.example/topic0-720.m3u8", label: "720p" },
        ],
        subtitles: [
          {
            url: "https://media.example/topic0-en.vtt",
            language: "en",
            label: "English",
          },
        ],
        documents: {
          ...emptyTopicCompanionDocuments(),
          markdown: "# Topic 0 Notes",
        },
      },
      {
        topicIndex: 1,
        key: "topic-1-key",
        title: "02. Schemas",
        url: "https://media.example/topic1.mp4",
        host: "media.example",
        sourceUrl: "https://training.example/courses/architecture/1",
        kind: "direct",
        detectedAt: 1_700_000_000_200,
        folderPath: ["Section 1"],
        qualityOptions: [],
        subtitles: [],
      },
    ],
  };
}
