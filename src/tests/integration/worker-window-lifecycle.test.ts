import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerWindowLifecycle } from "../../background/worker-window-lifecycle.ts";
import { tryFollowLinkedVideoInWorker } from "../../background/worker-window-lifecycle-helpers.ts";
import type { TrackScan, WorkerTabProbe } from "../../background/types.ts";

const probe: WorkerTabProbe = {
  scanId: "scan",
  workerWindowId: 20,
  trackUrl: "https://training.example/course",
  unresolvedLinks: {},
  queue: [0],
  queuePos: 0,
  topicIndex: 0,
  navigationIndex: 0,
  topicTitle: "Introduction",
  topicSection: "Foundations",
  linkedTitle: "",
  navigated: false,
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

function createBrowser() {
  const browser = {
    windows: {
      create: vi.fn(async () => ({ id: 20, tabs: [{ id: 30 }] })),
      remove: vi.fn(async () => {}),
    },
    tabs: {
      remove: vi.fn(async () => {}),
      update: vi.fn(async () => {}),
      sendMessage: vi.fn(async () => ({ ok: true })),
    },
    storage: {
      session: { set: vi.fn(async () => {}), remove: vi.fn(async () => {}) },
    },
    alarms: { create: vi.fn(async () => {}) },
  };

  vi.stubGlobal("chrome", browser);

  return browser;
}

afterEach(() => vi.unstubAllGlobals());

describe("worker window lifecycle", () => {
  it("opens a minimized window, schedules navigation and closes the last worker", async () => {
    const browser = createBrowser();

    const scan: TrackScan = {
      id: "scan",
      title: "Course",
      status: "scanning",
      nextTopicIndex: 0,
      currentTopicIndex: null,
      discovered: [],
      startedAt: 1,
      topics: [
        {
          id: "first",
          url: "https://training.example/course",
          fileTitle: "Introduction",
          folderPath: ["Course"],
          navigationIndex: 0,
        },
      ],
    };

    const activeScanWorkerTabs = new Map<string, Set<number>>();
    const clearWorkerEarlyAdvance = vi.fn();

    const lifecycle = createWorkerWindowLifecycle({
      getTrackScan: async () => scan,
      markTrackScanReady: vi.fn(async () => scan),
      activeScanWorkerTabs,
      clearWorkerEarlyAdvance,
      getTabProbe: async () => probe,
    });

    await lifecycle.startMinimizedWorkerScan("scan", [0]);

    expect(browser.windows.create).toHaveBeenCalledWith({
      url: "https://training.example/course",
      type: "popup",
      state: "minimized",
    });

    expect(activeScanWorkerTabs.get("scan")).toEqual(new Set([30]));

    expect(browser.alarms.create).toHaveBeenCalledWith(
      "track-navigate:30",
      expect.any(Object),
    );

    await lifecycle.triggerProbeNavigation(30);

    expect(browser.tabs.sendMessage).toHaveBeenCalledWith(
      30,
      expect.objectContaining({ type: "navigate-track-sidebar" }),
    );

    expect(await lifecycle.finishWorkerTab("scan", 30, 20)).toBe(true);
    expect(browser.windows.remove).toHaveBeenCalledWith(20);
    expect(activeScanWorkerTabs.size).toBe(0);
  });

  it("follows a linked video once and preserves the previous stream key", async () => {
    const browser = createBrowser();

    browser.tabs.sendMessage.mockResolvedValue({
      ok: true,
      url: "https://media.example/video.mp4",
      title: "Linked",
    } as { ok: boolean });

    expect(await tryFollowLinkedVideoInWorker(30, probe)).toBe(true);

    expect(browser.tabs.update).toHaveBeenCalledWith(30, {
      url: "https://media.example/video.mp4",
    });

    expect(browser.storage.session.set).toHaveBeenCalledWith({
      "track-probe:30": expect.objectContaining({
        followedLinkedVideo: true,
        previousStreamKey: "previous",
        linkedTitle: "Linked",
      }),
    });

    expect(
      await tryFollowLinkedVideoInWorker(30, {
        ...probe,
        streamCaptured: true,
      }),
    ).toBe(false);
  });
});

describe("worker window recovery", () => {
  function createLifecycle(currentProbe: WorkerTabProbe | null = probe) {
    const scan: TrackScan = {
      id: "scan",
      title: "Course",
      status: "scanning",
      nextTopicIndex: 0,
      currentTopicIndex: null,
      discovered: [],
      startedAt: 1,
      topics: [
        {
          id: "first",
          url: "https://training.example/course",
          fileTitle: "Introduction",
          folderPath: ["Course"],
          navigationIndex: 0,
        },
      ],
    };

    const dependencies = {
      getTrackScan: vi.fn(async () => scan as TrackScan | null),
      markTrackScanReady: vi.fn(async () => scan),
      activeScanWorkerTabs: new Map<string, Set<number>>(),
      clearWorkerEarlyAdvance: vi.fn(),
      getTabProbe: vi.fn(async () => currentProbe),
    };

    return {
      ...dependencies,
      lifecycle: createWorkerWindowLifecycle(dependencies),
    };
  }

  it("marks scans ready when there are no topics or the minimized window cannot open", async () => {
    const browser = createBrowser();
    const services = createLifecycle();

    await services.lifecycle.startMinimizedWorkerScan("scan", []);
    expect(services.markTrackScanReady).toHaveBeenCalledWith("scan");
    expect(browser.windows.create).not.toHaveBeenCalled();

    browser.windows.create.mockRejectedValue(new Error("Window unavailable"));
    await services.lifecycle.startMinimizedWorkerScan("scan", [0]);
    expect(services.markTrackScanReady).toHaveBeenCalledTimes(2);
    expect(services.activeScanWorkerTabs.size).toBe(0);
  });

  it("keeps the window open until the last worker finishes", async () => {
    const browser = createBrowser();
    const services = createLifecycle();

    services.activeScanWorkerTabs.set("scan", new Set([30, 31]));

    expect(await services.lifecycle.finishWorkerTab("scan", 30, 20)).toBe(
      false,
    );

    expect(browser.tabs.remove).toHaveBeenCalledWith(30);
    expect(browser.windows.remove).not.toHaveBeenCalled();
    expect(await services.lifecycle.finishWorkerTab("scan", 31, 20)).toBe(true);
    expect(browser.windows.remove).toHaveBeenCalledWith(20);
    expect(services.clearWorkerEarlyAdvance).toHaveBeenCalledTimes(2);
  });

  it("retries sidebar navigation after a rejected message and ignores missing probes", async () => {
    const browser = createBrowser();
    const services = createLifecycle();

    browser.tabs.sendMessage.mockRejectedValue(new Error("Tab loading"));
    await services.lifecycle.triggerProbeNavigation(30);

    expect(browser.storage.session.set).toHaveBeenLastCalledWith({
      "track-probe:30": expect.objectContaining({ navigationStarted: false }),
    });

    services.getTabProbe.mockResolvedValue(null);
    await services.lifecycle.triggerProbeNavigation(30);
    expect(browser.tabs.sendMessage).toHaveBeenCalledTimes(1);

    await services.lifecycle.closeWorker(30, null);
    expect(browser.tabs.remove).toHaveBeenCalledWith(30);
  });

  it("schedules each navigation path according to the next topic", async () => {
    const browser = createBrowser();
    const services = createLifecycle(null);

    const topic = {
      id: "next",
      url: "https://training.example/next",
      fileTitle: "Next",
      folderPath: [],
    };

    await services.lifecycle.dispatchNextWorkerStep(
      30,
      probe,
      topic,
      "https://training.example/linked",
      false,
    );

    expect(browser.tabs.update).toHaveBeenCalledWith(30, {
      url: "https://training.example/linked",
    });

    await services.lifecycle.dispatchNextWorkerStep(
      30,
      probe,
      topic,
      null,
      true,
    );

    expect(browser.tabs.update).toHaveBeenCalledWith(30, {
      url: probe.trackUrl,
    });

    expect(browser.alarms.create).toHaveBeenCalledWith(
      "track-navigate:30",
      expect.any(Object),
    );

    await services.lifecycle.dispatchNextWorkerStep(
      30,
      { ...probe, isSidebarButtons: false },
      topic,
      null,
      false,
    );

    expect(browser.tabs.update).toHaveBeenCalledWith(30, { url: topic.url });
  });
});
