// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hiddenFrameKey } from "../../background/background-helpers.ts";
import { emptyTopicCompanionDocuments } from "../../lib/materials/topic-assets.ts";
import {
  createBridgeProtocolHarness,
  dispatchBridgeWindowMessage,
  dispatchSpoofedBridgeMessages,
  installMessageListenerTracker,
  setHappyDomUrl,
  stubPostMessageBridge,
} from "../support/page-bridge-harness.ts";

const INITIAL_URL = location.href;
const TRUSTED_TOPIC_URL = "https://training.example/courses/systems/1";
const cleanupCallbacks: (() => void)[] = [];

beforeEach(() => {
  cleanupCallbacks.push(installMessageListenerTracker());
  setHappyDomUrl(TRUSTED_TOPIC_URL);
});

afterEach(() => {
  for (const cleanup of cleanupCallbacks.splice(0)) {
    cleanup();
  }

  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setHappyDomUrl(INITIAL_URL);
});

describe("page bridge and runtime protocol contract", () => {
  it("forwards emitCurrentTrackStream and emitPageTopicDocuments through window bridge into background handlers", async () => {
    stubPostMessageBridge();

    const harness = createBridgeProtocolHarness({
      tabId: 10,
      frameId: 0,
      tabUrl: TRUSTED_TOPIC_URL,
    });

    harness.pageTrackMessages.emitCurrentTrackStream({
      url: "",
      mediaUrl: "",
    });

    harness.pageTrackMessages.emitPageTopicDocuments(
      emptyTopicCompanionDocuments(),
    );

    expect(harness.sentRuntimeMessages).toHaveLength(0);

    const streamPayload = {
      url: "https://media.example/master.m3u8",
      mediaUrl: "https://media.example/master.m3u8",
      embedUrl: "https://player.vimeo.com/video/123",
    };

    harness.pageTrackMessages.emitCurrentTrackStream(streamPayload);

    await vi.waitFor(() =>
      expect(harness.recordTrackStream).toHaveBeenCalledWith(
        10,
        streamPayload,
        0,
      ),
    );

    const pdfEntry = {
      kind: "pdf" as const,
      url: "https://cdn.example/handout.pdf",
      filename: "handout.pdf",
    };

    harness.pageTrackMessages.emitPageTopicDocuments({
      ...emptyTopicCompanionDocuments(),
      markdown: "# Topic Notes",
      pdfs: [pdfEntry],
    });

    await vi.waitFor(() =>
      expect(harness.tabStates.get(10)?.documents).toEqual(
        expect.objectContaining({
          markdown: "# Topic Notes",
          pdfs: [pdfEntry],
        }),
      ),
    );
  });

  it("completes single-delivery fetch-media round-trip and collect-page-detections protocol", async () => {
    stubPostMessageBridge();

    const fetchMediaFromPage = vi.fn(async () => ({
      status: 200,
      body: "WEBVTT\n\n00:00.000 --> 00:01.000\nHello",
    }));

    const reportDirectVideos = vi.fn(async () => {});

    const harness = createBridgeProtocolHarness({
      tabId: 11,
      frameId: 0,
      tabUrl: TRUSTED_TOPIC_URL,
      fetchMediaFromPage,
      reportDirectVideos,
    });

    harness.contentRuntimeHandlers["fetch-media-from-page"](
      {
        type: "fetch-media-from-page",
        requestId: "media-req-1",
        url: "https://media.example/caption.vtt",
        responseType: "text",
      },
      vi.fn(),
    );

    await vi.waitFor(() =>
      expect(harness.sentRuntimeMessages).toContainEqual({
        type: "page-media-result",
        requestId: "media-req-1",
        response: {
          status: 200,
          body: "WEBVTT\n\n00:00.000 --> 00:01.000\nHello",
        },
      }),
    );

    expect(harness.pendingMediaFetches.size).toBe(0);

    dispatchBridgeWindowMessage({
      type: "fetch-media-result",
      requestId: "media-req-1",
      response: { status: 500, body: "duplicate" },
    });

    expect(harness.sentRuntimeMessages).toHaveLength(1);

    const detectionsResponse = await new Promise((resolve) => {
      harness.contentRuntimeHandlers["collect-page-detections"](
        { type: "collect-page-detections" },
        resolve,
      );
    });

    expect(detectionsResponse).toEqual({ ok: true });
    expect(harness.reportTracks).toHaveBeenCalledWith(true);
    expect(harness.reportEmbedPlayerIframes).toHaveBeenCalledWith(true);
    expect(reportDirectVideos).toHaveBeenCalledWith(true);
  });

  it("drives the probe-track-topics ack, topic-probed, and probe-done state machine and timeout guard", () => {
    vi.useFakeTimers();
    stubPostMessageBridge();

    const batchCalls: string[] = [];

    const harness = createBridgeProtocolHarness({
      tabId: 12,
      frameId: 0,
      tabUrl: TRUSTED_TOPIC_URL,
      handleBatchProbe: async (requestId) => {
        batchCalls.push(requestId);
      },
    });

    const onTopic = vi.fn();
    const onDone = vi.fn();

    harness.activeHeadlessProbes.set("probe-1", {
      scanId: "scan-1",
      tabId: 12,
      frameId: 0,
      timeout: null,
      onTopic,
      onDone,
    });

    const ackRespond = vi.fn();

    const isAsync = harness.contentRuntimeHandlers["probe-track-topics"](
      {
        type: "probe-track-topics",
        requestId: "probe-1",
        items: [
          { topicIndex: 0, id: "t0", title: "One", url: TRUSTED_TOPIC_URL },
        ],
      },
      ackRespond,
    );

    expect(isAsync).toBe(true);
    expect(batchCalls).toEqual(["probe-1"]);

    dispatchBridgeWindowMessage({
      type: "probe-track-topics-ack",
      requestId: "probe-1",
    });

    dispatchBridgeWindowMessage({
      type: "probe-track-topics-ack",
      requestId: "probe-1",
    });

    expect(ackRespond).toHaveBeenCalledTimes(1);
    expect(ackRespond).toHaveBeenCalledWith({ ok: true });

    vi.advanceTimersByTime(600);
    expect(ackRespond).toHaveBeenCalledTimes(1);

    dispatchBridgeWindowMessage({
      type: "track-topic-probed",
      requestId: "probe-1",
      topicIndex: 0,
      stream: { url: "https://media.example/topic0.m3u8" },
      partial: true,
    });

    expect(onTopic).toHaveBeenCalledWith(
      0,
      { url: "https://media.example/topic0.m3u8" },
      true,
    );

    dispatchBridgeWindowMessage({
      type: "track-topics-probe-done",
      requestId: "probe-1",
    });

    expect(onDone).toHaveBeenCalledWith([], {}, false, {});
    expect(harness.pendingTrackProbes.has("probe-1")).toBe(false);

    dispatchBridgeWindowMessage({
      type: "track-topic-probed",
      requestId: "probe-1",
      topicIndex: 1,
      stream: { url: "https://media.example/late.m3u8" },
    });

    expect(onTopic).toHaveBeenCalledTimes(1);

    const timeoutRespond = vi.fn();

    harness.contentRuntimeHandlers["probe-track-topics"](
      {
        type: "probe-track-topics",
        requestId: "probe-timeout",
        items: [],
      },
      timeoutRespond,
    );

    vi.advanceTimersByTime(500);

    expect(timeoutRespond).toHaveBeenCalledWith({
      ok: false,
      reason: "probe-not-ready",
    });
  });

  it("rejects spoofed origin, non-self source, mismatched tag, stale pageUrl, and mismatched document sourceUrl", async () => {
    const fetchMediaFromPage = vi.fn(async () => ({
      status: 200,
      body: "should-not-run",
    }));

    const harness = createBridgeProtocolHarness({
      tabId: 13,
      frameId: 0,
      tabUrl: TRUSTED_TOPIC_URL,
      fetchMediaFromPage,
    });

    harness.pendingMediaFetches.add("spoofed-fetch");
    dispatchSpoofedBridgeMessages();

    expect(harness.sentRuntimeMessages).toHaveLength(0);
    expect(fetchMediaFromPage).not.toHaveBeenCalled();

    const mismatchedDocumentsResponse = await harness.dispatchToBackground({
      type: "page-topic-documents",
      pageUrl: TRUSTED_TOPIC_URL,
      sourceUrl: "https://training.example/courses/systems/other",
      documents: {
        ...emptyTopicCompanionDocuments(),
        markdown: "# Spoofed",
      },
    });

    expect(mismatchedDocumentsResponse).toEqual({ ok: false });
    expect(harness.tabStates.size).toBe(0);
  });

  it("enforces hiddenFrameProbes sourceUrl for hidden frames vs tab.url for top-level frames", async () => {
    const hiddenTopicUrl = "https://training.example/courses/systems/99";
    const topLevelUrl = "https://training.example/courses/systems/1";

    setHappyDomUrl(hiddenTopicUrl);

    const harness = createBridgeProtocolHarness({
      tabId: 14,
      frameId: 42,
      tabUrl: topLevelUrl,
    });

    harness.hiddenFrameProbes.set(hiddenFrameKey(14, 42), {
      scanId: "scan-hidden",
      topicIndex: 4,
      sourceUrl: hiddenTopicUrl,
      topicTitle: "Hidden Topic",
      ruleId: 910002,
      onStream: vi.fn(),
      onSubtitles: vi.fn(),
    });

    const acceptedStream = await harness.dispatchToBackground({
      type: "page-track-stream",
      pageUrl: hiddenTopicUrl,
      stream: {
        url: "https://media.example/hidden.m3u8",
        sourceUrl: hiddenTopicUrl,
      },
    });

    expect(acceptedStream).toEqual({ ok: true });

    expect(harness.recordTrackStream).toHaveBeenCalledWith(
      14,
      {
        url: "https://media.example/hidden.m3u8",
        sourceUrl: hiddenTopicUrl,
      },
      42,
    );

    const rejectedMismatchedSource = await harness.dispatchToBackground({
      type: "page-track-stream",
      pageUrl: hiddenTopicUrl,
      stream: {
        url: "https://media.example/hidden.m3u8",
        sourceUrl: topLevelUrl,
      },
    });

    expect(rejectedMismatchedSource).toEqual({ ok: false });

    const acceptedSubtitles = await harness.dispatchToBackground({
      type: "page-subtitle-tracks",
      pageUrl: hiddenTopicUrl,
      tracks: [{ url: "https://media.example/sub.vtt", language: "en" }],
    });

    expect(acceptedSubtitles).toEqual({ ok: true });

    expect(harness.recordPageSubtitles).toHaveBeenCalledWith(
      14,
      [{ url: "https://media.example/sub.vtt", language: "en" }],
      42,
    );

    setHappyDomUrl(topLevelUrl);

    const rejectedTopFrameMismatch = await harness.dispatchToBackground(
      {
        type: "page-subtitle-tracks",
        pageUrl: "https://training.example/courses/systems/2",
        tracks: [{ url: "https://media.example/sub.vtt", language: "en" }],
      },
      {
        frameId: 0,
        url: "https://training.example/courses/systems/2",
      },
    );

    expect(rejectedTopFrameMismatch).toEqual({ ok: false });
  });
});
