// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTrackTopicSetupService } from "../../../app/track-topic-setup.ts";

function createSetup() {
  const appState = {
    selectedQualityManifestUrl: null as string | null,
    userSelectedQualityForUrl: "",
    selectedSubtitleTrack: null,
    sourceTabId: null as number | null,
    sourcePageUrl: "",
    trackFolderSegments: [] as readonly string[],
    trackCompletedIndices: new Set<number>(),
    activeTrackDownload: { topics: [] },
    manifestAnalysis: null,
  };

  const controls = {
    videoTitle: document.createElement("h1"),
    sourceHost: document.createElement("span"),
    container: document.createElement("select"),
    concurrency: document.createElement("select"),
    filename: document.createElement("input"),
    manifestUrl: document.createElement("input"),
    subtitleNote: document.createElement("p"),
    qualitySelect: document.createElement("select"),
  };

  const sendMessage = vi.fn(async () => ({ ok: true }));
  const get = vi.fn(async () => ({ preferredQualityLabel: "720p" }));

  vi.stubGlobal("chrome", {
    runtime: { sendMessage },
    storage: { local: { get } },
  });

  const dependencies = {
    appState,
    controls,
    getTrackDownloadId: () => "download",
    applyQualityChoices: vi.fn(),
    suppliedQualityChoices: vi.fn(() => ({
      kind: "master" as const,
      variants: [],
    })),
    analyze: vi.fn(async () => {}),
    updateOutputNote: vi.fn(),
  };

  return {
    ...dependencies,
    sendMessage,
    get,
    service: createTrackTopicSetupService(
      dependencies as unknown as Parameters<
        typeof createTrackTopicSetupService
      >[0],
    ),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("track topic setup", () => {
  it("configures the selected quality and authorizes the source", async () => {
    const setup = createSetup();

    const options = [
      { label: "1080p", url: "https://media.example/high.m3u8" },
      { label: "720p", url: "https://media.example/medium.m3u8" },
    ];

    await setup.service.prepareTrackTopic(
      {
        title: "Introduction",
        url: "https://media.example/master.m3u8",
        sourceUrl: "https://example.test/lesson",
        folderPath: ["Course"],
        qualityOptions: options,
      },
      { sourceTabId: 7, outputFormat: "mkv" },
    );

    expect(setup.appState.selectedQualityManifestUrl).toBe(options[1].url);
    expect(setup.appState.sourceTabId).toBe(7);
    expect(setup.appState.trackFolderSegments).toEqual(["Course"]);
    expect(setup.controls.videoTitle.textContent).toBe("Introduction");

    expect(setup.sendMessage).toHaveBeenCalledWith({
      type: "authorize-download-media",
      url: options[1].url,
      sourceUrl: "https://example.test/lesson",
    });

    expect(setup.applyQualityChoices).toHaveBeenCalledOnce();
    expect(setup.analyze).not.toHaveBeenCalled();
  });

  it("keeps the Track title in #video-title when trackDownload.title is set", async () => {
    const setup = createSetup();

    setup.controls.videoTitle.textContent = "Full Track Title";
    setup.controls.sourceHost.textContent = "Track download";

    await setup.service.prepareTrackTopic(
      {
        title: "1.1 First topic",
        url: "https://media.example/master.m3u8",
        sourceUrl: "https://example.test/lesson",
        folderPath: ["Course"],
        qualityOptions: [
          { label: "720p", url: "https://media.example/medium.m3u8" },
        ],
      },
      { title: "Full Track Title", sourceTabId: 7, outputFormat: "mkv" },
    );

    expect(setup.controls.videoTitle.textContent).toBe("Full Track Title");
    expect(setup.controls.sourceHost.textContent).toBe("Track download");
  });

  it("preserves a manually selected quality for the same topic", async () => {
    const setup = createSetup();

    setup.appState.userSelectedQualityForUrl =
      "https://media.example/master.m3u8";

    setup.appState.selectedQualityManifestUrl =
      "https://media.example/high.m3u8";

    await setup.service.prepareTrackTopic(
      {
        url: "https://media.example/master.m3u8",
        qualityOptions: [
          { label: "1080p", url: "https://media.example/high.m3u8" },
        ],
      },
      {},
    );

    expect(setup.appState.selectedQualityManifestUrl).toBe(
      "https://media.example/high.m3u8",
    );
  });

  it("analyzes missing quality options and records completion once per index", async () => {
    const setup = createSetup();

    await setup.service.prepareTrackTopic(
      { url: "https://media.example/video.mp4" },
      {},
    );

    expect(setup.analyze).toHaveBeenCalledOnce();
    expect(setup.controls.subtitleNote.hidden).toBe(true);
    await setup.service.recordCompletedTrackTopic({});
    await setup.service.recordCompletedTrackTopic({ topicIndex: 2 });
    expect(setup.appState.trackCompletedIndices.has(2)).toBe(true);

    expect(setup.appState.activeTrackDownload).toMatchObject({
      completedTopicIndices: [2],
    });

    expect(setup.sendMessage).toHaveBeenCalledWith({
      type: "complete-track-download-topic",
      trackDownloadId: "download",
      topicIndex: 2,
    });
  });
});
