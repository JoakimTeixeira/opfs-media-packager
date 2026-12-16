// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerTabProbe } from "../../background/worker-tab-probe.ts";
import type { TrackScan, WorkerTabProbe } from "../../background/types.ts";

const probe: WorkerTabProbe = {
  scanId: "scan",
  workerWindowId: 5,
  trackUrl: "https://course.example/c/course",
  unresolvedLinks: {},
  queue: [0, 1],
  queuePos: 0,
  topicIndex: 0,
  navigationIndex: null,
  topicTitle: "First",
  topicSection: "Course",
  linkedTitle: "",
  navigated: true,
  navigationStarted: false,
  followedLinkedVideo: false,
  previousStreamKey: "",
  lastStreamKey: "previous",
  streamCaptured: false,
  hasSubtitles: false,
  pendingSubtitles: [],
  triedApiEscalation: false,
  fanoutStarted: false,
  isSidebarButtons: true,
};

const scan = {
  id: "scan",
  status: "scanning",
  topics: [
    {
      url: "https://course.example/first",
      fileTitle: "First",
      folderPath: ["Course"],
    },
    {
      url: "https://course.example/second",
      fileTitle: "Second",
      folderPath: ["Course"],
      navigationIndex: 1,
    },
  ],
  discovered: [],
} as unknown as TrackScan;

function createServices() {
  const dependencies = {
    activeScanWorkerTabs: new Map<string, Set<number>>(),
    workerTabConcurrency: 2,
    getTabProbe: vi.fn(async () => probe as WorkerTabProbe | null),
    getTrackScan: vi.fn(async () => scan as TrackScan | null),
    clearWorkerEarlyAdvance: vi.fn(),
    closeWorker: vi.fn(async () => {}),
    tryFollowLinkedVideoInWorker: vi.fn(async () => false),
    incrementCheckedTopicCount: vi.fn(async () => null),
    finishWorkerTab: vi.fn(async () => true),
    markTrackScanReady: vi.fn(async () => null),
    dispatchNextWorkerStep: vi.fn(async () => {}),
    resolveExtraSubtitle: vi.fn(async () => null),
    storeProbeSubtitles: vi.fn(async () => {}),
    extractFrameDocuments: vi.fn(async () => undefined),
    storeDiscoveredTopic: vi.fn(async () => {}),
    documentsOnlyStream: vi.fn(),
    probeTrackTopicsInTab: vi.fn(async () => ({
      ok: true,
      rateLimited: false,
      unresolvedIndices: [1],
      unresolvedLinks: { "1": "https://course.example/linked" },
      unresolvedLinkLists: {},
    })),
    isPresent: <Value>(value: Value | null | undefined): value is Value =>
      value !== null && value !== undefined,
  };

  const set = vi.fn(async () => {});
  const remove = vi.fn(async () => {});

  vi.stubGlobal("chrome", { storage: { session: { set, remove } } });

  return {
    ...dependencies,
    set,
    remove,
    service: createWorkerTabProbe(
      dependencies as unknown as Parameters<typeof createWorkerTabProbe>[0],
    ),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("worker probe advancement", () => {
  it("closes workers when the scan has already finished", async () => {
    const services = createServices();

    services.getTrackScan.mockResolvedValue({ ...scan, status: "ready" });
    await services.service.advanceWorkerProbe(7);
    expect(services.closeWorker).toHaveBeenCalledWith(7, 5);
    expect(services.incrementCheckedTopicCount).not.toHaveBeenCalled();
  });

  it("finishes the scan when no topics remain", async () => {
    const services = createServices();

    services.getTabProbe.mockResolvedValue({ ...probe, queue: [0] });
    await services.service.advanceWorkerProbe(7);
    expect(services.finishWorkerTab).toHaveBeenCalledWith("scan", 7, 5);
    expect(services.markTrackScanReady).toHaveBeenCalledWith("scan");
    expect(services.probeTrackTopicsInTab).not.toHaveBeenCalled();
  });

  it("persists the next topic and follows its linked page after API escalation", async () => {
    const services = createServices();

    await services.service.advanceWorkerProbe(7);
    expect(services.probeTrackTopicsInTab).toHaveBeenCalledWith("scan", 7, [1]);

    expect(services.set).toHaveBeenCalledWith(
      expect.objectContaining({
        "track-probe:7": expect.objectContaining({
          topicIndex: 1,
          followedLinkedVideo: true,
          previousStreamKey: "previous",
        }),
      }),
    );

    expect(services.remove).toHaveBeenCalledOnce();

    expect(services.dispatchNextWorkerStep).toHaveBeenCalledWith(
      7,
      probe,
      scan.topics[1],
      "https://course.example/linked",
      false,
    );
  });

  it("waits for a linked video before advancing the queue", async () => {
    const services = createServices();

    services.tryFollowLinkedVideoInWorker.mockResolvedValue(true);
    await services.service.advanceWorkerProbe(7);
    expect(services.incrementCheckedTopicCount).not.toHaveBeenCalled();
    expect(services.dispatchNextWorkerStep).not.toHaveBeenCalled();
  });
});
