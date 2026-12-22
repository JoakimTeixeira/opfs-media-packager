import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTopicStreamRescanner,
  resolveLiveSourceTab,
  selectRescannedStream,
  type TopicRescanRequest,
} from "../../../background/topic-stream-rescan.ts";
import type {
  DiscoveredTopicStream,
  TrackScan,
} from "../../../background/types.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sampleTopic = {
  id: "topic-2",
  url: "https://training.example/c/geo/sections/1/lessons/2",
  fileTitle: "1.2 Geo Topic",
  folderPath: ["1. Basics"],
  navigationIndex: 1,
};

function makeDiscovered(
  overrides: Partial<DiscoveredTopicStream> = {},
): DiscoveredTopicStream {
  return {
    key: "key:fresh",
    url: "https://cdn.example/fresh.m3u8",
    host: "cdn.example",
    title: "1.2 Geo Topic",
    sourceUrl: sampleTopic.url,
    embedUrl: "https://player.vimeo.com/video/11111111",
    kind: "master",
    qualityOptions: [],
    subtitles: [],
    detectedAt: 0,
    folderPath: sampleTopic.folderPath,
    topicIndex: 0,
    ...overrides,
  };
}

function makeHarness(overrides: {
  readonly runHeadless?: (
    scanId: string,
    tabId: number | null,
    scans: Map<string, TrackScan>,
  ) => Promise<void>;
  readonly resolveSourceTab?: (
    tabId: number | null,
    address: string,
  ) => Promise<number | null>;
  readonly attemptTimeoutMs?: number;
}) {
  const scans = new Map<string, TrackScan>();
  const removed: string[] = [];
  const markedReady: string[] = [];
  const scannedUrls: string[] = [];

  const rescanner = createTopicStreamRescanner({
    getTrackScan: async (scanId) => scans.get(scanId) ?? null,
    setTrackScan: async (scan) => {
      scans.set(scan.id, scan);
    },
    markTrackScanReady: async (scanId) => {
      markedReady.push(scanId);
      const current = scans.get(scanId);

      if (!current) {
        return null;
      }

      const updated: TrackScan = { ...current, status: "ready" };

      scans.set(scanId, updated);

      return updated;
    },
    removeTrackScan: async (scanId) => {
      removed.push(scanId);
      scans.delete(scanId);
    },
    runHeadlessTrackScan: async (scanId, tabId) => {
      const scan = scans.get(scanId);

      if (scan?.topics[0]) {
        scannedUrls.push(scan.topics[0].url);
      }

      await overrides.runHeadless?.(scanId, tabId, scans);
    },
    resolveSourceTab: overrides.resolveSourceTab ?? (async (tabId) => tabId),
    attemptTimeoutMs: overrides.attemptTimeoutMs ?? 50,
    pollIntervalMs: 1,
    wait: async () => undefined,
  });

  return { rescanner, scans, removed, markedReady, scannedUrls };
}

function makeRequest(
  overrides: Partial<TopicRescanRequest> = {},
): TopicRescanRequest {
  return {
    trackTopic: sampleTopic,
    trackUrl: "https://training.example/c/geo/sections/1/lessons/1",
    sourceTabId: 7,
    sourceUrl: sampleTopic.url,
    embedUrl: "https://player.vimeo.com/video/11111111",
    isPrimary: true,
    ...overrides,
  };
}

describe("topic stream rescan", () => {
  it("keeps recovery scans away from the user's source tab", async () => {
    const observedTabs: (number | null)[] = [];

    const harness = makeHarness({
      runHeadless: async (scanId, tabId, scans) => {
        observedTabs.push(tabId);
        const current = scans.get(scanId)!;

        scans.set(scanId, {
          ...current,
          status: "ready",
          discovered: [makeDiscovered()],
        });
      },
    });

    await harness.rescanner.rescanTopicStream(makeRequest({ sourceTabId: 7 }));
    expect(observedTabs).toEqual([null]);
  });

  it("returns the refreshed primary stream from the topic URL and removes the ephemeral scan", async () => {
    const fresh = makeDiscovered();

    const harness = makeHarness({
      runHeadless: async (scanId, _tabId, scans) => {
        const current = scans.get(scanId)!;

        scans.set(scanId, {
          ...current,
          status: "ready",
          discovered: [fresh],
        });
      },
    });

    const result = await harness.rescanner.rescanTopicStream(makeRequest());

    expect(result).toBe(fresh);
    expect(harness.scannedUrls).toEqual([sampleTopic.url]);
    expect(harness.removed).toHaveLength(1);
    expect(harness.markedReady).toHaveLength(1);
    expect(harness.scans.size).toBe(0);
  });

  it("falls back to trackUrl after the first attempt yields nothing or times out", async () => {
    const fresh = makeDiscovered({
      url: "https://cdn.example/from-track.m3u8",
    });

    const clock = { tick: 0 };

    const scans = new Map<string, TrackScan>();
    const removed: string[] = [];
    const markedReady: string[] = [];
    const scannedUrls: string[] = [];

    const rescanner = createTopicStreamRescanner({
      getTrackScan: async (scanId) => scans.get(scanId) ?? null,
      setTrackScan: async (scan) => {
        scans.set(scan.id, scan);
      },
      markTrackScanReady: async (scanId) => {
        markedReady.push(scanId);

        return null;
      },
      removeTrackScan: async (scanId) => {
        removed.push(scanId);
        scans.delete(scanId);
      },
      runHeadlessTrackScan: async (scanId) => {
        const current = scans.get(scanId)!;

        scannedUrls.push(current.topics[0].url);

        if (scannedUrls.length === 2) {
          scans.set(scanId, {
            ...current,
            status: "ready",
            discovered: [fresh],
          });
        }
      },
      resolveSourceTab: async () => null,
      attemptTimeoutMs: 10,
      pollIntervalMs: 1,
      now: () => {
        clock.tick += 10;

        return clock.tick;
      },
      wait: async () => undefined,
    });

    const result = await rescanner.rescanTopicStream(makeRequest());

    expect(result?.url).toBe("https://cdn.example/from-track.m3u8");

    expect(scannedUrls).toEqual([
      sampleTopic.url,
      "https://training.example/c/geo/sections/1/lessons/1",
    ]);

    expect(markedReady).toHaveLength(2);
    expect(removed).toHaveLength(2);
    expect(scans.size).toBe(0);
  });

  it("returns null and cleans up when both attempts fail", async () => {
    const harness = makeHarness({
      runHeadless: async (scanId, _tabId, scans) => {
        const current = scans.get(scanId)!;

        scans.set(scanId, { ...current, status: "ready", discovered: [] });
      },
    });

    expect(await harness.rescanner.rescanTopicStream(makeRequest())).toBeNull();
    expect(harness.removed).toHaveLength(2);
    expect(harness.scans.size).toBe(0);
  });

  it("deduplicates concurrent rescans for the same topic", async () => {
    const counter = { runs: 0 };

    const harness = makeHarness({
      runHeadless: async (scanId, _tabId, scans) => {
        counter.runs += 1;
        await Promise.resolve();
        const current = scans.get(scanId)!;

        scans.set(scanId, {
          ...current,
          status: "ready",
          discovered: [makeDiscovered()],
        });
      },
    });

    const first = harness.rescanner.rescanTopicStream(makeRequest());
    const second = harness.rescanner.rescanTopicStream(makeRequest());
    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(counter.runs).toBe(1);
    expect(firstResult).toBe(secondResult);
  });

  it("validates live source tabs by existence and origin", async () => {
    vi.stubGlobal("chrome", {
      tabs: {
        get: vi.fn(async (tabId: number) => {
          if (tabId === 1) {
            return { url: "https://training.example/c/other" };
          }

          if (tabId === 2) {
            return { url: "https://different.example/page" };
          }

          throw new Error("No tab with id");
        }),
      },
    });

    expect(await resolveLiveSourceTab(null, sampleTopic.url)).toBeNull();
    expect(await resolveLiveSourceTab(1, sampleTopic.url)).toBe(1);
    expect(await resolveLiveSourceTab(2, sampleTopic.url)).toBeNull();
    expect(await resolveLiveSourceTab(3, sampleTopic.url)).toBeNull();
  });

  it("matches extra videos by sourceUrl or embedUrl and never substitutes the primary video", () => {
    const extraBySource = {
      key: "extra-1",
      url: "https://cdn.example/extra-1.m3u8",
      host: "cdn.example",
      title: "Extra 1",
      sourceUrl: "https://training.example/extra-1",
      kind: "master" as const,
      qualityOptions: [],
      subtitles: [],
    };

    const extraByEmbed = {
      key: "extra-2",
      url: "https://cdn.example/extra-2.m3u8",
      host: "cdn.example",
      title: "Extra 2",
      sourceUrl: "https://training.example/extra-2",
      embedUrl: "https://player.vimeo.com/video/22222222",
      kind: "master" as const,
      qualityOptions: [],
      subtitles: [],
    };

    const discovered = [
      makeDiscovered({ extraVideos: [extraBySource, extraByEmbed] }),
    ];

    expect(
      selectRescannedStream(discovered, {
        isPrimary: false,
        sourceUrl: "https://training.example/extra-1",
        embedUrl: "",
      })?.url,
    ).toBe("https://cdn.example/extra-1.m3u8");

    expect(
      selectRescannedStream(discovered, {
        isPrimary: false,
        sourceUrl: "",
        embedUrl: "https://player.vimeo.com/video/22222222",
      })?.url,
    ).toBe("https://cdn.example/extra-2.m3u8");

    expect(
      selectRescannedStream(discovered, {
        isPrimary: false,
        sourceUrl: "https://training.example/missing",
        embedUrl: "",
      }),
    ).toBeNull();
  });
});
