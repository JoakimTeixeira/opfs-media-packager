// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createTrackVideoQueue } from "../../../app/track-video-queue.ts";
import { createTrackDownloadRunner } from "../../../app/track-download-runner.ts";

function createVideoQueue() {
  const appState = {
    trackVideoActive: false,
    trackVideoSkipped: false,
    currentTrackResourceId: null as string | null,
    currentTrackTopicOrder: 0,
    trackDownloadCancelled: false,
    activeTrackDownload: null as {
      readonly title?: string;
      readonly topics?: readonly {
        readonly topicIndex?: number;
        readonly url?: string;
        readonly embedUrl?: string;
      }[];
    } | null,
  };

  const button = document.createElement("button");

  const download = vi.fn(async () => ({
    outcome: "completed" as const,
    savedFilename: "video.mp4",
    skipped: false,
  }));

  const dependencies = {
    appState,
    videoDownloader: {
      downloadDirectTrackVideo: download,
      runHlsTrackVideo: download,
    },
    collectDocumentSourceUrls: () => [],
    trackResourceId: (
      order: number,
      kind: "video" | "subtitle",
      ordinal: number,
    ) => `${order}:${kind}:${ordinal}`,
    setTrackResourceProgress: vi.fn(),
    setStatus: vi.fn(),
    skipVideoButton: button,
    retryDelayMs: 0,
  };

  return {
    ...dependencies,
    download,
    button,
    queue: createTrackVideoQueue(dependencies),
  };
}

describe("track video queue", () => {
  it("records completed primary and extra videos and resets controls", async () => {
    const services = createVideoQueue();
    const savedVideos: { sourceUrl: string; filename: string }[] = [];

    const activity = {
      hadContent: false,
      downloadedAny: false,
      skippedVideoCount: 0,
    };

    const item = {
      title: "Introduction",
      url: "https://media.example/video.mp4",
      sourceUrl: "https://example.test/lesson",
      extraVideos: [
        { url: "https://media.example/extra.m3u8", title: "Extra" },
      ],
    };

    expect(
      await services.queue.runTrackTopicVideos(item, {}, savedVideos, activity),
    ).toBe(true);

    expect(services.download).toHaveBeenCalledTimes(2);
    expect(savedVideos).toHaveLength(2);

    expect(activity).toEqual({
      hadContent: true,
      downloadedAny: true,
      skippedVideoCount: 0,
    });

    expect(services.setTrackResourceProgress).toHaveBeenCalledWith(
      "0:subtitle:1",
      "completed",
      100,
    );

    expect(services.appState.trackVideoActive).toBe(false);
    expect(services.button.hidden).toBe(true);
  });

  it("continues after a user skips a video during an aborted download", async () => {
    const services = createVideoQueue();

    services.download.mockImplementationOnce(async () => {
      services.appState.trackVideoSkipped = true;
      throw new DOMException("Cancelled", "AbortError");
    });

    const activity = {
      hadContent: false,
      downloadedAny: false,
      skippedVideoCount: 0,
    };

    expect(
      await services.queue.runTrackTopicVideos(
        {
          url: "https://media.example/video.mp4",
          extraVideos: [
            { url: "https://media.example/extra.mp4", title: "Extra" },
          ],
        },
        {},
        [],
        activity,
      ),
    ).toBe(true);

    expect(activity.skippedVideoCount).toBe(1);
    expect(activity.downloadedAny).toBe(true);

    expect(services.setStatus).toHaveBeenCalledWith(
      "Video skipped",
      expect.any(String),
    );

    expect(services.appState.currentTrackResourceId).toBeNull();
  });

  it("propagates failures and resets the active state", async () => {
    const services = createVideoQueue();

    services.download.mockRejectedValue(new Error("Network failure"));

    await expect(
      services.queue.runTrackTopicVideos(
        { url: "https://media.example/video.mp4" },
        {},
        [],
        { hadContent: false, downloadedAny: false, skippedVideoCount: 0 },
      ),
    ).rejects.toThrow("Network failure");

    expect(services.setTrackResourceProgress).toHaveBeenCalledWith(
      "0:video:0",
      "failed",
      0,
    );

    expect(services.appState.trackVideoActive).toBe(false);
  });

  it("refreshes an expired embed stream and retries once on failure", async () => {
    const services = createVideoQueue();

    const topic = {
      topicIndex: 0,
      title: "2.7 Clustering",
      url: "https://media.example/expired.m3u8",
      embedUrl: "https://player.vimeo.com/video/12345678",
      sourceUrl: "https://training.example/c/geo/sections/2/lessons/7",
    };

    services.appState.activeTrackDownload = {
      title: "GEO",
      topics: [topic],
    };

    const sendMessage = vi.fn(async () => ({
      stream: {
        url: "https://media.example/fresh.m3u8",
        embedUrl: "https://player.vimeo.com/video/12345678",
        kind: "master",
        qualityOptions: [],
        subtitles: [],
      },
    }));

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    services.download
      .mockRejectedValueOnce(new Error("HTTP 403"))
      .mockResolvedValueOnce({
        outcome: "completed",
        savedFilename: "2.7 Clustering.mp4",
        skipped: false,
      });

    try {
      expect(
        await services.queue.runTrackTopicVideos(
          topic,
          services.appState.activeTrackDownload,
          [],
          { hadContent: false, downloadedAny: false, skippedVideoCount: 0 },
        ),
      ).toBe(true);

      expect(sendMessage).toHaveBeenCalledWith({
        type: "refresh-embed-stream",
        embedUrl: "https://player.vimeo.com/video/12345678",
        sourceUrl: "https://training.example/c/geo/sections/2/lessons/7",
        title: "2.7 Clustering",
        sourceTabId: null,
      });

      expect(services.download).toHaveBeenCalledTimes(2);

      expect(services.appState.activeTrackDownload?.topics?.[0]?.url).toBe(
        "https://media.example/fresh.m3u8",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("proactively refreshes an expiring manifest URL before the first download attempt", async () => {
    const services = createVideoQueue();

    const topic = {
      topicIndex: 0,
      title: "3.1 UCP",
      url: "https://media.example/exp=1000000000~acl=%2Fa/playlist.m3u8",
      sourceUrl: "https://training.example/c/geo/sections/3/lessons/1",
    };

    services.appState.activeTrackDownload = {
      title: "GEO",
      topics: [topic],
    };

    const sendMessage = vi.fn(async () => ({
      stream: {
        url: "https://media.example/exp=1999999999~acl=%2Fa/fresh.m3u8",
        kind: "master",
        qualityOptions: [],
        subtitles: [],
      },
    }));

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    services.download.mockResolvedValueOnce({
      outcome: "completed",
      savedFilename: "3.1 UCP.mp4",
      skipped: false,
    });

    try {
      expect(
        await services.queue.runTrackTopicVideos(
          topic,
          services.appState.activeTrackDownload,
          [],
          { hadContent: false, downloadedAny: false, skippedVideoCount: 0 },
        ),
      ).toBe(true);

      expect(sendMessage).toHaveBeenCalledOnce();
      expect(services.download).toHaveBeenCalledOnce();

      expect(services.download).toHaveBeenCalledWith(
        expect.objectContaining({
          url: "https://media.example/exp=1999999999~acl=%2Fa/fresh.m3u8",
        }),
        expect.any(Object),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

function createRunner() {
  const appState = {
    activeTrackDownload: null,
    trackRunActive: false,
    trackDownloadCancelled: false,
    trackVideoSkipped: false,
    trackCompletedIndices: new Set<number>(),
    trackDownloadedDocumentsByKey: new Map(),
    trackExistingDownloads: null as Set<string> | null,
    trackExistingDownloadPathsById: new Map<number, string>(),
    trackFolderSegments: [] as string[],
  };

  const unsubscribe = vi.fn();
  const cancelBackgroundRefresh = vi.fn();

  const refreshExistingDownloadsInBackground = vi.fn(() => ({
    promise: Promise.resolve(0),
    cancel: cancelBackgroundRefresh,
  }));

  const dependencies = {
    appState,
    trackDownloadNote: document.createElement("p"),
    hasResumableTrackPlan: () => false,
    updateDownloadButtonLabel: vi.fn(),
    subscribeExistingDownloadEvictions: () => unsubscribe,
    loadExistingDownloadsIndex: vi.fn(async () => new Set<string>()),
    refreshExistingDownloadsInBackground,
    seedCompletedTrackDocuments: vi.fn(),
    withDownloadTabKeepAlive: async <Result>(
      operation: () => Promise<Result>,
    ) => operation(),
    processTrackQueueTopic: vi.fn(async () => true),
    setBusy: vi.fn(),
    finalizeTrackQueueStatus: vi.fn(),
  };

  return {
    ...dependencies,
    unsubscribe,
    cancelBackgroundRefresh,
    runner: createTrackDownloadRunner(dependencies),
  };
}

describe("track download runner", () => {
  it("loads the first pending folder and processes topics in order", async () => {
    const services = createRunner();

    await services.runner.runTrackDownloads({
      completedTopicIndices: [1],
      topics: [
        { topicIndex: 1 },
        { topicIndex: 2, folderPath: ["Course"] },
        { topicIndex: 3 },
      ],
    });

    expect(services.loadExistingDownloadsIndex).toHaveBeenCalledWith(
      ["Course"],
      { quick: true },
    );

    expect(services.refreshExistingDownloadsInBackground).toHaveBeenCalledWith([
      "Course",
    ]);

    expect(services.cancelBackgroundRefresh).toHaveBeenCalledOnce();

    expect(services.processTrackQueueTopic).toHaveBeenCalledTimes(3);
    expect(services.seedCompletedTrackDocuments).toHaveBeenCalledOnce();
    expect(services.unsubscribe).toHaveBeenCalledOnce();
    expect(services.appState.activeTrackDownload).toBeNull();
    expect(services.appState.trackRunActive).toBe(false);
    expect(services.finalizeTrackQueueStatus).toHaveBeenCalledOnce();
  });

  it("rejects empty plans before starting and cleans up after a queue failure", async () => {
    const services = createRunner();

    await expect(services.runner.runTrackDownloads({})).rejects.toThrow(
      "did not find",
    );

    services.processTrackQueueTopic.mockRejectedValueOnce(
      new Error("Queue failure"),
    );

    await expect(
      services.runner.runTrackDownloads({ topics: [{}] }),
    ).rejects.toThrow("Queue failure");

    expect(services.unsubscribe).toHaveBeenCalledOnce();
    expect(services.setBusy).toHaveBeenCalledWith(false);
    expect(services.appState.trackRunActive).toBe(false);
  });

  it("stops processing when cancellation is requested", async () => {
    const services = createRunner();

    services.processTrackQueueTopic.mockImplementationOnce(async () => {
      services.appState.trackDownloadCancelled = true;

      return true;
    });

    await services.runner.runTrackDownloads({ topics: [{}, {}] });
    expect(services.processTrackQueueTopic).toHaveBeenCalledOnce();
    expect(services.unsubscribe).toHaveBeenCalledOnce();
  });
});
