// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import {
  createTrackTopicQueue,
  type TrackQueueTopicContext,
} from "../../../app/track-topic-queue.ts";
import { createNonvideoTopicDownloadService } from "../../../app/nonvideo-topic-download.ts";
import {
  countTopicCompanionDocuments,
  emptyTopicCompanionDocuments,
} from "../../../lib/materials/topic-assets.ts";

function createQueue() {
  const appState = {
    currentTrackTopicOrder: 0,
    activeTrackDownload: null,
    trackDownloadCancelled: false,
    trackDownloadedDocumentsByKey: new Map(),
    trackExistingDownloads: null,
    trackCompletedIndices: new Set<number>(),
  };

  const dependencies = {
    appState,
    trackDownloadNote: document.createElement("p"),
    runNonVideoTrackTopic: vi.fn(async () => ({
      status: "completed" as const,
    })),
    runTrackTopicVideos: vi.fn(async () => true),
    runDocumentsDownloadPhase: vi.fn(async () => ({
      outcome: "completed" as const,
      savedCount: 1,
    })),
    recordCompletedTrackTopic: vi.fn(async () => {}),
    loadExistingDownloadsIndex: vi.fn(async () => new Set<string>()),
    setStatus: vi.fn(),
  };

  return { ...dependencies, queue: createTrackTopicQueue(dependencies) };
}

function createContext(): TrackQueueTopicContext {
  return {
    index: 0,
    item: {
      topicIndex: 1,
      title: "Introduction",
      url: "https://media.example/video.mp4",
      folderPath: ["Course"],
    },
    totalTopics: 2,
    initialPlan: { trackDownloadMode: "all" },
    queueState: { consecutiveAuthFailures: 0, haltedKind: null },
    runStats: {
      downloaded: 0,
      skippedExisting: 0,
      skippedVideoCount: 0,
      completedTopics: 0,
    },
    failures: [],
    settledRoots: new Set(),
  };
}

describe("track queue workflow", () => {
  it("downloads videos and companion documents and records completion", async () => {
    const services = createQueue();
    const context = createContext();

    const item = {
      ...context.item,
      documents: { ...emptyTopicCompanionDocuments(), markdown: "Notes" },
    };

    expect(
      await services.queue.processTrackQueueTopic({ ...context, item }),
    ).toBe(true);

    expect(services.runTrackTopicVideos).toHaveBeenCalledOnce();
    expect(services.runDocumentsDownloadPhase).toHaveBeenCalledOnce();
    expect(services.recordCompletedTrackTopic).toHaveBeenCalledWith(item);
    expect(context.runStats.completedTopics).toBe(1);

    expect(services.loadExistingDownloadsIndex).toHaveBeenCalledWith(
      ["Course"],
      { quick: true },
    );
  });

  it("routes document-only topics and skips completed indices", async () => {
    const services = createQueue();
    const context = createContext();

    services.appState.trackCompletedIndices.add(1);
    expect(await services.queue.processTrackQueueTopic(context)).toBe(true);
    expect(services.loadExistingDownloadsIndex).not.toHaveBeenCalled();
    services.appState.trackCompletedIndices.clear();

    expect(
      await services.queue.processTrackQueueTopic({
        ...context,
        initialPlan: { trackDownloadMode: "documents" },
      }),
    ).toBe(true);

    expect(services.runNonVideoTrackTopic).toHaveBeenCalledOnce();
    expect(services.runTrackTopicVideos).not.toHaveBeenCalled();
  });

  it("pauses after repeated access failures and reports the reason", async () => {
    const services = createQueue();
    const context = createContext();

    const queue = createTrackTopicQueue({
      ...services,
      runTrackTopicVideos: async () => {
        throw new Error("HTTP 403 Forbidden");
      },
    });

    const log = vi.spyOn(console, "info").mockImplementation(() => {});

    try {
      expect(await queue.processTrackQueueTopic(context)).toBe(true);
      expect(await queue.processTrackQueueTopic(context)).toBe(false);
      expect(context.queueState.haltedKind).toBe("unauthorized");

      queue.finalizeTrackQueueStatus(
        2,
        context.failures,
        context.queueState.haltedKind,
      );

      expect(services.setStatus).toHaveBeenCalledWith(
        "Track download paused: access denied",
        expect.any(String),
      );
    } finally {
      log.mockRestore();
    }
  });

  it("reports cancellation and preserves completed topics", () => {
    const services = createQueue();

    services.appState.trackDownloadCancelled = true;
    services.queue.finalizeTrackQueueStatus(2, [], null);

    expect(services.setStatus).toHaveBeenCalledWith(
      "Track download cancelled",
      expect.stringContaining("remain"),
    );
  });

  it("does not mark a topic completed when companion documents or subtitles failed", async () => {
    const services = createQueue();
    const context = createContext();

    const docFailQueue = createTrackTopicQueue({
      ...services,
      runDocumentsDownloadPhase: vi.fn(async () => ({
        outcome: "completed" as const,
        savedCount: 0,
        failedDocuments: ["guide.pdf"],
      })),
    });

    const item = {
      ...context.item,
      documents: { ...emptyTopicCompanionDocuments(), markdown: "Notes" },
    };

    expect(
      await docFailQueue.processTrackQueueTopic({ ...context, item }),
    ).toBe(true);

    expect(services.recordCompletedTrackTopic).not.toHaveBeenCalled();

    expect(context.failures).toEqual([
      "Introduction (Missing resources: guide.pdf)",
    ]);

    const subContext = createContext();

    const subFailQueue = createTrackTopicQueue({
      ...services,
      runTrackTopicVideos: vi.fn(async (_topic, _plan, _saved, activity) => {
        activity.failedResources?.push("Introduction subtitle");

        return true;
      }),
    });

    expect(await subFailQueue.processTrackQueueTopic(subContext)).toBe(true);
    expect(services.recordCompletedTrackTopic).not.toHaveBeenCalled();

    expect(subContext.failures).toEqual([
      "Introduction (Missing resources: Introduction subtitle)",
    ]);
  });
});

describe("nonvideo topic downloads", () => {
  function createServices() {
    return {
      appState: {
        trackDownloadCancelled: false,
        trackFolderSegments: [],
        sourceTabId: null,
        sourcePageUrl: "",
        currentTrackTopicOrder: 0,
        currentTrackResourceId: null,
        controller: null,
      },
      elements: {
        videoTitle: document.createElement("h1"),
        sourceHost: document.createElement("span"),
        formatNote: document.createElement("p"),
        subtitleNote: document.createElement("p"),
        progress: document.createElement("progress"),
      },
      trackResourceId: (_order: number, kind: string, ordinal: number) =>
        `${kind}-${ordinal}`,
      setTrackResourceProgress: vi.fn(),
      setBusy: vi.fn(),
      withDownloadTabKeepAlive: async <T>(operation: () => Promise<T>) =>
        operation(),
      setStatus: vi.fn(),
      currentDownloadSubfolder: () => "Course",
      isAlreadyDownloadedFile: () => false,
      subtitleText: vi.fn(async () => "WEBVTT"),
      saveBrowserDownload: vi.fn(
        async (_contents: Blob | Uint8Array | string, filename: string) =>
          filename,
      ),
      countTopicCompanionDocuments,
      downloadTopicCompanionDocuments: vi.fn(async () => 1),
      recordCompletedTrackTopic: vi.fn(async () => {}),
    };
  }

  it("saves subtitles and documents for a topic without a video", async () => {
    const services = createServices();
    const download = createNonvideoTopicDownloadService(services);

    const item = {
      title: "Reading",
      subtitles: [
        {
          url: "https://media.example/en.vtt",
          language: "en",
          label: "English",
        },
      ],
      documents: { ...emptyTopicCompanionDocuments(), markdown: "Notes" },
    };

    expect(
      await download.runNonVideoTrackTopic(item, {}, "all", new Map()),
    ).toMatchObject({ status: "completed", skippedExisting: false });

    expect(services.saveBrowserDownload).toHaveBeenCalledOnce();
    expect(services.downloadTopicCompanionDocuments).toHaveBeenCalledOnce();
    expect(services.recordCompletedTrackTopic).toHaveBeenCalledWith(item);
    expect(services.appState.controller).toBeNull();
  });

  it("honors document-only mode and clears the controller on cancellation", async () => {
    const services = createServices();

    const download = createNonvideoTopicDownloadService({
      ...services,
      downloadTopicCompanionDocuments: async () => {
        throw new DOMException("Cancelled", "AbortError");
      },
    });

    const item = {
      title: "Reading",
      subtitles: [
        {
          url: "https://media.example/en.vtt",
          language: "en",
          label: "English",
        },
      ],
      documents: { ...emptyTopicCompanionDocuments(), markdown: "Notes" },
    };

    expect(
      await download.runNonVideoTrackTopic(item, {}, "documents", new Map()),
    ).toEqual({ status: "cancelled" });

    expect(services.subtitleText).not.toHaveBeenCalled();
    expect(services.appState.controller).toBeNull();
  });
});
