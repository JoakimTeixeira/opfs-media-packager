import { afterEach, describe, expect, it, vi } from "vitest";
import { createSubtitleRecordingService } from "../../background/subtitle-recording.ts";
import type {
  TabDetectionState,
  HiddenFrameProbe,
} from "../../background/types.ts";

const pageUrl = "https://course.example/lesson";
const subtitleUrl = "https://media.example/english.vtt";

function createService(frame: HiddenFrameProbe | null = null) {
  const state = {
    current: { pageUrl, streams: [], subtitles: [] } as TabDetectionState,
  };

  const setState = vi.fn(async (_tabId: number, next: TabDetectionState) => {
    state.current = next;
  });

  const storeProbeSubtitles = vi.fn(async () => {});

  const resolveExtraSubtitle = vi.fn(async () => ({
    url: subtitleUrl,
    label: "english.vtt",
    language: "en",
  }));

  const getTab = vi.fn(async () => ({ url: pageUrl, title: "Introduction" }));

  const sendMessage = vi.fn(async () => ({
    tracks: [{ url: subtitleUrl, language: "en" }],
  }));

  vi.stubGlobal("chrome", { tabs: { get: getTab, sendMessage } });

  const service = createSubtitleRecordingService({
    getState: async () => state.current,
    setState,
    enqueueDetection: async <Result>(operation: () => Promise<Result>) =>
      operation(),
    hiddenFrameProbes: frame ? new Map([["7:3", frame]]) : new Map(),
    hiddenFrameKey: (tabId, frameId) => `${tabId}:${frameId}`,
    resolveHiddenFrameProbe: () => frame,
    resolveExtraSubtitle,
    inspectSubtitle: async () => ({ language: "en" }),
    storeProbeSubtitles,
    isSubtitleUrl: (url) => url.endsWith(".vtt"),
  });

  return {
    service,
    setState,
    storeProbeSubtitles,
    resolveExtraSubtitle,
    sendMessage,
    getTab,
    state: () => state.current,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("subtitle recording", () => {
  it("records successful subtitle requests and ignores duplicates and errors", async () => {
    const services = createService();

    const details = {
      tabId: 7,
      frameId: 0,
      parentFrameId: -1,
      statusCode: 200,
      url: subtitleUrl,
    } as chrome.webRequest.OnCompletedDetails;

    await services.service.recordSubtitle({ ...details, statusCode: 404 });
    expect(services.setState).not.toHaveBeenCalled();
    await services.service.recordSubtitle(details);
    await services.service.recordSubtitle(details);
    expect(services.state().subtitles).toHaveLength(1);
    expect(services.setState).toHaveBeenCalledOnce();
    expect(services.storeProbeSubtitles).toHaveBeenCalledOnce();
  });

  it("collects active page tracks and rejects stale tab state", async () => {
    const services = createService();

    const tracks = await services.service.collectActiveTabSubtitles(
      7,
      pageUrl,
      "Introduction",
      [],
    );

    expect(tracks).toHaveLength(1);

    services.getTab.mockResolvedValue({
      url: "https://course.example/other",
      title: "Other",
    });

    expect(
      await services.service.mergeSubtitlesIntoTabState(7, pageUrl, tracks),
    ).toEqual([]);
  });

  it("routes hidden frame subtitles to the owning probe", async () => {
    const onSubtitles = vi.fn();

    const frame: HiddenFrameProbe = {
      scanId: "scan",
      topicIndex: 1,
      sourceUrl: pageUrl,
      topicTitle: "Introduction",
      ruleId: 1,
      onStream: vi.fn(),
      onSubtitles,
    };

    const services = createService(frame);

    await services.service.recordPageSubtitles(
      7,
      [{ url: subtitleUrl, language: "en" }],
      3,
    );

    expect(onSubtitles).toHaveBeenCalledOnce();
    expect(services.setState).not.toHaveBeenCalled();

    await services.service.recordSubtitle({
      tabId: 7,
      frameId: 3,
      parentFrameId: 0,
      statusCode: 200,
      url: subtitleUrl,
    } as chrome.webRequest.OnCompletedDetails);

    expect(onSubtitles).toHaveBeenCalledTimes(2);
  });
});
