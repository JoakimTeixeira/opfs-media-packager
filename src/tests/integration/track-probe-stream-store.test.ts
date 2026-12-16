import { afterEach, describe, expect, it, vi } from "vitest";
import { createTrackProbeStreamStore } from "../../background/track-probe-stream-store.ts";
import type {
  ProbedStream,
  TrackScan,
  WorkerTabProbe,
} from "../../background/types.ts";

const stream: ProbedStream = {
  key: "video",
  url: "https://media.example/video.m3u8",
  sourceUrl: "https://course.example/lesson",
  title: "Introduction",
  host: "media.example",
  kind: "media",
  qualityOptions: [],
  subtitles: [],
  detectedAt: 1,
};

const subtitle = {
  url: "https://media.example/english.vtt",
  language: "en",
  label: "English",
};

function createStore(discovered = true, previousStreamKey = "") {
  const probe = {
    previousStreamKey,
    scanId: "scan",
    topicIndex: 1,
    navigated: true,
    streamCaptured: true,
    hasSubtitles: false,
  } as WorkerTabProbe;

  const scan = {
    id: "scan",
    discovered: discovered ? [{ ...stream, topicIndex: 1 }] : [],
  } as unknown as TrackScan;

  const updateTrackScan = vi.fn(
    async (_id: string, transform: (value: TrackScan) => TrackScan | null) =>
      transform(scan),
  );

  const dependencies = {
    getTabProbe: async () => probe,
    getTrackScan: async () => scan,
    getState: async () => ({
      pageUrl: stream.sourceUrl,
      streams: [],
      subtitles: [],
    }),
    updateTrackScan,
    storeDiscoveredTopic: vi.fn(async () => {}),
    scheduleWorkerEarlyAdvance: vi.fn(),
  };

  const set = vi.fn(async () => {});

  vi.stubGlobal("chrome", { storage: { session: { set } } });

  return {
    ...dependencies,
    set,
    store: createTrackProbeStreamStore(dependencies),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("track probe stream storage", () => {
  it("stores the discovered stream and schedules a quick advance with subtitles", async () => {
    const services = createStore();

    await services.store.storeProbedStream(7, {
      ...stream,
      subtitles: [subtitle],
    });

    expect(services.storeDiscoveredTopic).toHaveBeenCalledWith(
      "scan",
      1,
      expect.objectContaining({ subtitles: [subtitle] }),
      { rejectDuplicateFromOtherTopic: true },
    );

    expect(services.set).toHaveBeenCalledOnce();
    expect(services.scheduleWorkerEarlyAdvance).toHaveBeenCalledWith(7, 400);
  });

  it("attaches subtitles to an existing topic or buffers them until discovery", async () => {
    const existing = createStore();

    await existing.store.storeProbeSubtitles(7, [subtitle]);
    expect(existing.updateTrackScan).toHaveBeenCalledOnce();
    expect(existing.scheduleWorkerEarlyAdvance).toHaveBeenCalledWith(7, 250);
    const pending = createStore(false);

    await pending.store.storeProbeSubtitles(7, [subtitle]);

    expect(pending.set).toHaveBeenCalledWith(
      expect.objectContaining({
        "track-probe:7": expect.objectContaining({
          pendingSubtitles: [subtitle],
        }),
      }),
    );

    expect(pending.scheduleWorkerEarlyAdvance).not.toHaveBeenCalled();
  });

  it("ignores a stream captured for the previous topic", async () => {
    const services = createStore(true, "video");

    await services.store.storeProbedStream(7, stream);
    expect(services.storeDiscoveredTopic).not.toHaveBeenCalled();
  });
});
