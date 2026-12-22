// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createTrackVideoDownloader } from "../../../app/track-video-download.ts";
import type { TrackTopicDownload } from "../../../app/track-download-types.ts";

type Dependencies = Parameters<typeof createTrackVideoDownloader>[0];

function createDependencies() {
  const dependencies: Dependencies = {
    appState: {
      trackDownloadCancelled: false,
      trackFolderSegments: [],
      sourceTabId: null,
      sourcePageUrl: "",
      controller: null,
    },
    elements: {
      videoTitle: document.createElement("h1"),
      sourceHost: document.createElement("span"),
      filename: document.createElement("input"),
      manifestUrl: document.createElement("input"),
      subtitleNote: document.createElement("p"),
      progress: document.createElement("progress"),
      container: document.createElement("select"),
    },
    isAlreadyDownloadedFile: vi.fn(() => false),
    subtitleText: vi.fn(async () => "WEBVTT\n\nHello"),
    saveBrowserDownload: vi.fn(async (_contents, filename) => filename),
    currentDownloadSubfolder: () => "Course",
    runRegisteredBrowserDownload: vi.fn(async (_url, filename) => filename),
    recordDownloadedRelativePath: vi.fn(),
    setBusy: vi.fn(),
    withDownloadTabKeepAlive: async (operation) => operation(),
    setStatus: vi.fn(),
    prepareTrackTopic: vi.fn(async () => {}),
    startDownload: vi.fn(async () => "completed" as const),
  };

  return dependencies;
}

const topic: TrackTopicDownload = {
  title: "Introduction",
  url: "https://media.example/video.mp4",
  kind: "direct",
  folderPath: ["Course", "Section"],
  sourceUrl: "https://training.example/lesson",
  subtitles: [
    { url: "https://media.example/en.vtt", language: "en", label: "English" },
  ],
};

describe("track video downloads", () => {
  it("saves a direct video and its subtitle and clears the busy state", async () => {
    const dependencies = createDependencies();

    const result = await createTrackVideoDownloader(
      dependencies,
    ).downloadDirectTrackVideo(topic, { sourceTabId: 7 });

    expect(result).toMatchObject({ outcome: "completed", skipped: false });
    expect(dependencies.runRegisteredBrowserDownload).toHaveBeenCalledOnce();

    expect(dependencies.saveBrowserDownload).toHaveBeenCalledWith(
      expect.stringContaining("Hello"),
      expect.stringMatching(/\.vtt$/),
      "text/vtt;charset=utf-8",
    );

    expect(dependencies.appState).toMatchObject({
      sourceTabId: 7,
      controller: null,
    });

    expect(dependencies.setBusy).toHaveBeenLastCalledWith(false);
  });

  it("downloads a missing subtitle for an existing video without downloading the video again", async () => {
    const dependencies = createDependencies();

    const result = await createTrackVideoDownloader({
      ...dependencies,
      isAlreadyDownloadedFile: (filename) => filename.endsWith(".mp4"),
    }).downloadDirectTrackVideo(topic, {});

    expect(result).toMatchObject({ outcome: "completed", skipped: false });
    expect(dependencies.runRegisteredBrowserDownload).not.toHaveBeenCalled();
    expect(dependencies.saveBrowserDownload).toHaveBeenCalledOnce();
  });

  it("skips existing videos when subtitles are disabled", async () => {
    const dependencies = createDependencies();

    const result = await createTrackVideoDownloader({
      ...dependencies,
      isAlreadyDownloadedFile: () => true,
    }).downloadDirectTrackVideo(topic, { subtitleDownloadPreference: "none" });

    expect(result).toMatchObject({ outcome: "completed", skipped: true });
    expect(dependencies.subtitleText).not.toHaveBeenCalled();
  });

  it("rejects unsafe video URLs before starting a download", async () => {
    const dependencies = createDependencies();

    await expect(
      createTrackVideoDownloader(dependencies).downloadDirectTrackVideo(
        { ...topic, url: "javascript:alert(1)" },
        {},
      ),
    ).rejects.toThrow("Unsafe direct video URL");

    expect(dependencies.setBusy).not.toHaveBeenCalled();
  });

  it("clears the controller when a browser download is cancelled", async () => {
    const dependencies = createDependencies();

    const result = await createTrackVideoDownloader({
      ...dependencies,
      runRegisteredBrowserDownload: async () => {
        throw new DOMException("Cancelled", "AbortError");
      },
    }).downloadDirectTrackVideo(topic, {});

    expect(result.outcome).toBe("cancelled");
    expect(dependencies.appState.controller).toBeNull();

    expect(dependencies.setStatus).toHaveBeenCalledWith(
      "Download cancelled",
      expect.any(String),
    );
  });

  it("prepares and starts HLS downloads and skips existing HLS videos", async () => {
    const dependencies = createDependencies();
    const downloader = createTrackVideoDownloader(dependencies);

    const result = await downloader.runHlsTrackVideo(
      { ...topic, kind: "master" },
      { outputFormat: "mp4" },
    );

    expect(result.outcome).toBe("completed");
    expect(dependencies.prepareTrackTopic).toHaveBeenCalledOnce();
    expect(dependencies.startDownload).toHaveBeenCalledOnce();

    const existing = createTrackVideoDownloader({
      ...dependencies,
      isAlreadyDownloadedFile: () => true,
    });

    expect(
      await existing.runHlsTrackVideo(topic, {
        outputFormat: "mp4",
        subtitleDownloadPreference: "none",
      }),
    ).toMatchObject({ skipped: true });

    expect(dependencies.startDownload).toHaveBeenCalledOnce();
  });
});

describe("track video download recovery", () => {
  it("completes the video when a subtitle service fails", async () => {
    const dependencies = createDependencies();
    const log = vi.spyOn(console, "info").mockImplementation(() => {});

    try {
      const result = await createTrackVideoDownloader({
        ...dependencies,
        retryDelayMs: 0,
        subtitleText: async () => {
          throw new Error("Subtitle unavailable");
        },
      }).downloadDirectTrackVideo(topic, {});

      expect(result).toMatchObject({
        outcome: "completed",
        skipped: false,
        subtitleStatus: "failed",
      });

      expect(dependencies.saveBrowserDownload).not.toHaveBeenCalled();
      expect(dependencies.appState.controller).toBeNull();
      expect(log).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
    }
  });

  it("cancels the direct download when subtitle retrieval is aborted", async () => {
    const dependencies = createDependencies();

    const result = await createTrackVideoDownloader({
      ...dependencies,
      subtitleText: async () => {
        throw new DOMException("Cancelled", "AbortError");
      },
    }).downloadDirectTrackVideo(topic, {});

    expect(result.outcome).toBe("cancelled");
    expect(dependencies.appState.controller).toBeNull();
    expect(dependencies.saveBrowserDownload).not.toHaveBeenCalled();
  });

  it("saves missing HLS subtitles for an existing MP4", async () => {
    const dependencies = createDependencies();

    const result = await createTrackVideoDownloader({
      ...dependencies,
      isAlreadyDownloadedFile: (filename) => filename.endsWith(".mp4"),
    }).runHlsTrackVideo({ ...topic, kind: "master" }, { outputFormat: "mp4" });

    expect(result).toMatchObject({ outcome: "completed", skipped: false });
    expect(dependencies.saveBrowserDownload).toHaveBeenCalledOnce();
    expect(dependencies.prepareTrackTopic).not.toHaveBeenCalled();
    expect(dependencies.appState.controller).toBeNull();
    expect(dependencies.setBusy).toHaveBeenLastCalledWith(false);
  });

  it("cleans up when an existing video subtitle is cancelled", async () => {
    const dependencies = createDependencies();

    const result = await createTrackVideoDownloader({
      ...dependencies,
      isAlreadyDownloadedFile: (filename) => filename.endsWith(".mp4"),
      subtitleText: async () => {
        throw new DOMException("Cancelled", "AbortError");
      },
    }).runHlsTrackVideo({ ...topic, kind: "master" }, { outputFormat: "mp4" });

    expect(result.outcome).toBe("cancelled");
    expect(dependencies.appState.controller).toBeNull();
    expect(dependencies.saveBrowserDownload).not.toHaveBeenCalled();
  });

  it("monitors an active in-progress direct Chrome download instead of skipping it", async () => {
    const dependencies = createDependencies();
    const monitorBrowserDownload = vi.fn(async () => {});

    const result = await createTrackVideoDownloader({
      ...dependencies,
      isAlreadyDownloadedFile: () => true,
      findInProgressDownload: vi.fn(async () => ({
        id: 15,
        filename: "C:\\Downloads\\Course\\Introduction.mp4",
      })),
      monitorBrowserDownload,
    }).downloadDirectTrackVideo(topic, { subtitleDownloadPreference: "none" });

    expect(monitorBrowserDownload).toHaveBeenCalledWith(
      15,
      expect.any(AbortSignal),
    );

    expect(result).toMatchObject({ outcome: "completed", skipped: false });
    expect(dependencies.runRegisteredBrowserDownload).not.toHaveBeenCalled();
    expect(dependencies.recordDownloadedRelativePath).toHaveBeenCalled();
  });

  it("monitors an active in-progress HLS Chrome download and falls back if interrupted", async () => {
    const dependencies = createDependencies();
    const monitorBrowserDownload = vi.fn(async () => {});

    const activeResult = await createTrackVideoDownloader({
      ...dependencies,
      isAlreadyDownloadedFile: () => true,
      findInProgressDownload: vi.fn(async () => ({
        id: 16,
        filename: "C:\\Downloads\\Course\\Introduction.mp4",
      })),
      monitorBrowserDownload,
    }).runHlsTrackVideo(
      { ...topic, kind: "master" },
      { outputFormat: "mp4", subtitleDownloadPreference: "none" },
    );

    expect(monitorBrowserDownload).toHaveBeenCalledWith(
      16,
      expect.any(AbortSignal),
    );

    expect(activeResult).toMatchObject({
      outcome: "completed",
      skipped: false,
    });

    expect(dependencies.prepareTrackTopic).not.toHaveBeenCalled();

    const fallbackDependencies = createDependencies();

    const fallbackResult = await createTrackVideoDownloader({
      ...fallbackDependencies,
      findInProgressDownload: vi.fn(async () => ({
        id: 17,
        filename: "C:\\Downloads\\Course\\Introduction.mp4",
      })),
      monitorBrowserDownload: vi.fn(async () => {
        throw new Error("Chrome interrupted the file download.");
      }),
    }).runHlsTrackVideo({ ...topic, kind: "master" }, { outputFormat: "mp4" });

    expect(fallbackResult).toMatchObject({
      outcome: "completed",
      skipped: false,
    });

    expect(fallbackDependencies.prepareTrackTopic).toHaveBeenCalledOnce();
    expect(fallbackDependencies.startDownload).toHaveBeenCalledOnce();
  });
});
