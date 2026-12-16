// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createSingleVideoDownloadService } from "../../app/single-video-download.ts";
import { parseHlsManifest } from "../../hls-parser.ts";
import { emptyTopicCompanionDocuments } from "../../lib/materials/topic-assets.ts";

type Dependencies = Parameters<typeof createSingleVideoDownloadService>[0];

const mediaManifest =
  "#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:5,\npart.ts\n#EXT-X-ENDLIST";

function createDownload() {
  const master = parseHlsManifest(
    "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1280x720\nvideo.m3u8",
    "https://media.example/master.m3u8",
  );

  if (master.type !== "master") {
    throw new Error("Expected master manifest");
  }

  const controls = {
    manifestUrl: document.createElement("input"),
    quality: document.createElement("select"),
    filename: document.createElement("input"),
    container: document.createElement("select"),
    concurrency: document.createElement("select"),
    progress: document.createElement("progress"),
  };

  controls.manifestUrl.value = "https://media.example/master.m3u8";
  controls.filename.value = "Introduction";
  controls.quality.innerHTML = '<option value="0">Default</option>';
  controls.container.innerHTML = '<option value="mp4">MP4</option>';
  controls.concurrency.innerHTML = '<option value="2">2</option>';

  const dependencies: Dependencies = {
    appState: {
      manifestAnalysis: master,
      controller: null,
      activeDownloadJob: null,
      trackRunActive: false,
      selectedSubtitleTrack: {
        url: "https://media.example/en.vtt",
        language: "en",
        label: "English",
      },
      singleDownloadDocuments: {
        ...emptyTopicCompanionDocuments(),
        markdown: "Notes",
      },
      trackExistingDownloads: null,
    },
    controls,
    fetchText: vi.fn(async () => mediaManifest),
    subtitleText: vi.fn(async () => "WEBVTT\n\nHello"),
    remuxSegmentsAndSave: vi.fn(async () => 123),
    saveBrowserDownload: vi.fn(async (_contents, filename) => filename),
    withDownloadTabKeepAlive: async (operation) => operation(),
    setStatus: vi.fn(),
    setBusy: vi.fn(),
    persistRun: vi.fn(),
    updateResourceProgress: vi.fn(),
    isAlreadyDownloadedFile: () => false,
    currentDownloadSubfolder: () => "Course",
    loadExistingDownloadsIndex: vi.fn(async () => new Set<string>()),
    downloadTopicCompanionDocuments: vi.fn(async () => 1),
  };

  return dependencies;
}

describe("single video download workflow", () => {
  it("remuxes a completed playlist, saves subtitles and downloads companion documents", async () => {
    const dependencies = createDownload();

    expect(
      await createSingleVideoDownloadService(dependencies).startDownload(),
    ).toBe("completed");

    expect(dependencies.remuxSegmentsAndSave).toHaveBeenCalledWith(
      expect.objectContaining({
        outputFormat: "mp4",
        parallel: 2,
        embeddedSubtitle: null,
      }),
    );

    expect(dependencies.saveBrowserDownload).toHaveBeenCalledWith(
      expect.stringContaining("Hello"),
      expect.stringMatching(/\.vtt$/),
      "text/vtt",
    );

    expect(dependencies.downloadTopicCompanionDocuments).toHaveBeenCalledOnce();

    expect(dependencies.appState).toMatchObject({
      controller: null,
      trackExistingDownloads: null,
    });

    expect(dependencies.setBusy).toHaveBeenLastCalledWith(false);
  });

  it("rejects unfinished playlists before remuxing", async () => {
    const dependencies = createDownload();

    const service = createSingleVideoDownloadService({
      ...dependencies,
      fetchText: async () => mediaManifest.replace("#EXT-X-ENDLIST", ""),
    });

    await expect(service.startDownload()).rejects.toThrow("Live or unfinished");
    expect(dependencies.remuxSegmentsAndSave).not.toHaveBeenCalled();
    expect(dependencies.appState.controller).toBeNull();
  });

  it("cleans up after cancellation during remuxing", async () => {
    const dependencies = createDownload();

    const service = createSingleVideoDownloadService({
      ...dependencies,
      remuxSegmentsAndSave: async () => {
        throw new DOMException("Cancelled", "AbortError");
      },
    });

    expect(await service.startDownload()).toBe("cancelled");

    expect(dependencies.persistRun).toHaveBeenCalledWith({
      state: "cancelled",
    });

    expect(dependencies.appState.controller).toBeNull();
  });
});
