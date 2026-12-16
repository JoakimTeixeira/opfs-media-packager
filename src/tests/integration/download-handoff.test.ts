// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { initializeDownloadRequestHandoffs } from "../../app/download-request-handoff.ts";
import { parseHlsManifest } from "../../hls-parser.ts";
import { emptyTopicCompanionDocuments } from "../../lib/materials/topic-assets.ts";

type Dependencies = Parameters<typeof initializeDownloadRequestHandoffs>[0];

function createServices() {
  const master = parseHlsManifest(
    "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nvideo.m3u8",
    "https://media.example/master.m3u8",
  );

  if (master.type !== "master") {
    throw new Error("Expected master manifest");
  }

  const dependencies: Dependencies = {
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
      videoTitle: document.createElement("h1"),
      sourceHost: document.createElement("span"),
      container: document.createElement("select"),
      concurrency: document.createElement("select"),
      filename: document.createElement("input"),
      subtitleNote: document.createElement("p"),
      manifestUrl: document.createElement("input"),
      trackDownloadNote: document.createElement("p"),
    },
    downloadRequestId: "download",
    trackDownloadId: null,
    preferencesReady: Promise.resolve(),
    downloadSubfolderReady: Promise.resolve(),
    runSingleDocumentsHandoff: vi.fn(async () => {}),
    analyze: vi.fn(async () => {}),
    applyQualityChoices: vi.fn(),
    suppliedQualityChoices: () => master,
    startDownload: vi.fn(async () => "completed" as const),
    runTrackDownloads: vi.fn(async () => {}),
    renderTrackResourceProgress: vi.fn(),
    setTrackResourceProgress: vi.fn(),
    setStatus: vi.fn(),
    setFailure: vi.fn(),
    updateOutputNote: vi.fn(),
  };

  return dependencies;
}

afterEach(() => vi.unstubAllGlobals());

describe("download request handoffs", () => {
  it("configures and starts a requested video after preferences are ready", async () => {
    const dependencies = createServices();

    vi.stubGlobal("chrome", {
      runtime: {
        sendMessage: async () => ({
          download: {
            url: "https://media.example/master.m3u8",
            title: "Introduction",
            sourceTabId: 7,
            sourceUrl: "https://training.example/lesson",
            autoStart: true,
            subtitle: {
              url: "https://media.example/en.vtt",
              language: "en",
              label: "English",
            },
          },
        }),
      },
    });

    initializeDownloadRequestHandoffs(dependencies);

    await vi.waitFor(() =>
      expect(dependencies.startDownload).toHaveBeenCalledOnce(),
    );

    expect(dependencies.appState).toMatchObject({
      sourceTabId: 7,
      autoStart: true,
    });

    expect(dependencies.elements.manifestUrl.value).toBe(
      "https://media.example/master.m3u8",
    );

    expect(dependencies.elements.subtitleNote.textContent).toContain("en");
    expect(dependencies.analyze).toHaveBeenCalledOnce();
  });

  it("routes document-only handoffs without analyzing a video", async () => {
    const dependencies = createServices();
    const documents = { ...emptyTopicCompanionDocuments(), markdown: "Notes" };

    vi.stubGlobal("chrome", {
      runtime: {
        sendMessage: async () => ({
          download: {
            url: "",
            downloadMode: "documents",
            documents,
          },
        }),
      },
    });

    initializeDownloadRequestHandoffs(dependencies);

    await vi.waitFor(() =>
      expect(dependencies.runSingleDocumentsHandoff).toHaveBeenCalledOnce(),
    );

    expect(dependencies.appState.singleDownloadDocuments).toBe(documents);
    expect(dependencies.analyze).not.toHaveBeenCalled();
  });

  it("restores completed topics and renders their resources before resuming a track", async () => {
    const dependencies = {
      ...createServices(),
      downloadRequestId: null,
      trackDownloadId: "track",
    };

    const plan = {
      title: "Course",
      completedTopicIndices: [1],
      topics: [
        {
          topicIndex: 1,
          title: "Introduction",
          url: "https://media.example/video.mp4",
          kind: "direct",
        },
      ],
    };

    vi.stubGlobal("chrome", {
      runtime: { sendMessage: async () => ({ trackDownload: plan }) },
    });

    initializeDownloadRequestHandoffs(dependencies);

    await vi.waitFor(() =>
      expect(dependencies.runTrackDownloads).toHaveBeenCalledWith(plan),
    );

    expect(dependencies.appState.trackCompletedIndices.has(1)).toBe(true);
    expect(dependencies.renderTrackResourceProgress).toHaveBeenCalledOnce();
    expect(dependencies.setTrackResourceProgress).toHaveBeenCalled();
  });
});
