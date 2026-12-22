// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createTrackVideoQueue } from "../../../app/track-video-queue.ts";

function createVideoQueue() {
  const appState = {
    trackVideoActive: false,
    trackVideoSkipped: false,
    currentTrackResourceId: null as string | null,
    currentTrackTopicOrder: 0,
    trackDownloadCancelled: false,
    activeTrackDownload: null,
  };

  const download = vi.fn(async () => ({
    outcome: "completed" as const,
    savedFilename: "video.mp4",
    skipped: false,
    subtitleStatus: "saved" as "saved" | "skipped" | "failed" | "none",
  }));

  const setTrackResourceProgress = vi.fn();
  const setStatus = vi.fn();

  const queue = createTrackVideoQueue({
    appState,
    videoDownloader: {
      downloadDirectTrackVideo: download,
      runHlsTrackVideo: download,
    },
    collectDocumentSourceUrls: () => [],
    trackResourceId: (order, kind, ordinal) => `${order}:${kind}:${ordinal}`,
    setTrackResourceProgress,
    setStatus,
    skipVideoButton: document.createElement("button"),
    retryDelayMs: 0,
  });

  return { appState, download, setTrackResourceProgress, setStatus, queue };
}

describe("track video queue transient retry and subtitle status", () => {
  it("retries non-refreshable video once after a transient error", async () => {
    const services = createVideoQueue();

    services.download
      .mockRejectedValueOnce(new Error("HTTP 503 Service Unavailable"))
      .mockResolvedValueOnce({
        outcome: "completed",
        savedFilename: "video.mp4",
        skipped: false,
        subtitleStatus: "saved",
      });

    expect(
      await services.queue.runTrackTopicVideos(
        { url: "https://media.example/video.mp4" },
        {},
        [],
        {
          hadContent: false,
          downloadedAny: false,
          skippedVideoCount: 0,
          failedResources: [],
        },
      ),
    ).toBe(true);

    expect(services.download).toHaveBeenCalledTimes(2);

    expect(services.setTrackResourceProgress).toHaveBeenCalledWith(
      "0:video:0",
      "completed",
      100,
    );
  });

  it("records failed subtitles at 0% instead of completed and skips existing subtitles honestly", async () => {
    const failedServices = createVideoQueue();

    failedServices.download.mockResolvedValueOnce({
      outcome: "completed",
      savedFilename: "video.mp4",
      skipped: false,
      subtitleStatus: "failed",
    });

    const activity = {
      hadContent: false,
      downloadedAny: false,
      skippedVideoCount: 0,
      failedResources: [] as string[],
    };

    await failedServices.queue.runTrackTopicVideos(
      { title: "1.1 Intro", url: "https://media.example/video.mp4" },
      {},
      [],
      activity,
    );

    expect(failedServices.setTrackResourceProgress).toHaveBeenCalledWith(
      "0:subtitle:0",
      "failed",
      0,
      "Failed after 0 retries",
    );

    expect(activity.failedResources).toEqual(["1.1 Intro subtitle"]);

    const skippedServices = createVideoQueue();

    skippedServices.download.mockResolvedValueOnce({
      outcome: "completed",
      savedFilename: "video.mp4",
      skipped: true,
      subtitleStatus: "skipped",
    });

    await skippedServices.queue.runTrackTopicVideos(
      { title: "1.2 Existing", url: "https://media.example/video.mp4" },
      {},
      [],
      {
        hadContent: false,
        downloadedAny: false,
        skippedVideoCount: 0,
        failedResources: [],
      },
    );

    expect(skippedServices.setTrackResourceProgress).toHaveBeenCalledWith(
      "0:subtitle:0",
      "completed",
      100,
    );
  });
});

describe("persistent video failures", () => {
  it("preserves access errors for the track queue pause policy", async () => {
    const services = createVideoQueue();

    services.download.mockRejectedValue(new Error("HTTP 403 Forbidden"));

    await expect(
      services.queue.runTrackTopicVideos(
        { url: "https://media.example/video.mp4" },
        {},
        [],
        {
          hadContent: false,
          downloadedAny: false,
          skippedVideoCount: 0,
          failedResources: [],
        },
      ),
    ).rejects.toThrow("HTTP 403");

    expect(services.download).toHaveBeenCalledTimes(4);
  });

  it("retries a failed video three times and continues the queue", async () => {
    const services = createVideoQueue();

    services.download.mockRejectedValue(new Error("Network failure"));

    const activity = {
      hadContent: false,
      downloadedAny: false,
      skippedVideoCount: 0,
      failedResources: [] as string[],
    };

    expect(
      await services.queue.runTrackTopicVideos(
        { title: "Video", url: "https://media.example/video.mp4" },
        {},
        [],
        activity,
      ),
    ).toBe(true);

    expect(services.download).toHaveBeenCalledTimes(4);
    expect(activity.failedResources).toEqual(["Video"]);

    expect(services.setTrackResourceProgress).toHaveBeenCalledWith(
      "0:video:0",
      "failed",
      0,
      "Failed after 3 retries",
    );

    expect(services.appState.trackVideoActive).toBe(false);
  });
});
