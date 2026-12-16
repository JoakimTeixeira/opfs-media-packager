// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TrackOutline } from "../../../lib/track/track-plan.ts";
import { installWindowBridge } from "../../../content/window-bridge.ts";

const registeredListeners: EventListenerOrEventListenerObject[] = [];

function createBridge() {
  vi.useFakeTimers();
  const pendingMediaFetches = new Set(["media"]);
  const sendResponse = vi.fn();
  const ackTimer = setTimeout(() => {}, 10_000);
  const pending = { ackDone: false, ackTimer, sendResponse };
  const pendingTrackProbes = new Map([["probe", pending]]);
  const sendMessage = vi.fn();
  const publishTrackOutline = vi.fn();
  const listeners = vi.spyOn(window, "addEventListener");

  installWindowBridge({
    pendingMediaFetches,
    pendingTrackProbes,
    isCurrentPageMessage: (message) => message.pageUrl === location.href,
    isObjectRecord: (value): value is Record<string, unknown> =>
      typeof value === "object" && value !== null,
    isTrackOutlinePayload: (value): value is TrackOutline =>
      typeof value === "object" && value !== null && "topics" in value,
    sendMessage,
    publishTrackOutline,
  });

  const listener = listeners.mock.calls.find(
    ([type]) => type === "message",
  )?.[1];

  if (listener) {
    registeredListeners.push(listener);
  }

  const send = (
    data: Record<string, unknown>,
    origin = location.origin,
    source: Window | null = window,
  ) =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { source: "opfs-media-packager", ...data },
        origin,
        source,
      }),
    );

  return {
    send,
    sendMessage,
    publishTrackOutline,
    pendingMediaFetches,
    pendingTrackProbes,
    pending,
    sendResponse,
  };
}

afterEach(() => {
  for (const listener of registeredListeners.splice(0)) {
    window.removeEventListener("message", listener);
  }

  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("window bridge", () => {
  it("accepts only matching media requests from the current origin and window", () => {
    const bridge = createBridge();

    const message = {
      type: "fetch-media-result",
      requestId: "media",
      response: { ok: true },
    };

    bridge.send(message, "https://other.example");
    bridge.send(message, location.origin, null);
    expect(bridge.sendMessage).not.toHaveBeenCalled();
    bridge.send(message);
    bridge.send(message);
    expect(bridge.sendMessage).toHaveBeenCalledOnce();
    expect(bridge.pendingMediaFetches.size).toBe(0);
  });

  it("acknowledges probes once and forwards results until completion", () => {
    const bridge = createBridge();

    bridge.send({ type: "probe-track-topics-ack", requestId: "probe" });
    bridge.send({ type: "probe-track-topics-ack", requestId: "probe" });
    expect(bridge.sendResponse).toHaveBeenCalledOnce();
    expect(bridge.sendResponse).toHaveBeenCalledWith({ ok: true });

    bridge.send({
      type: "track-topic-probed",
      requestId: "probe",
      topicIndex: 2,
      partial: true,
    });

    expect(bridge.sendMessage).toHaveBeenCalledWith({
      type: "track-topic-probed",
      requestId: "probe",
      topicIndex: 2,
      stream: null,
      partial: true,
    });

    bridge.send({
      type: "track-topics-probe-done",
      requestId: "probe",
      rateLimited: true,
    });

    expect(bridge.pendingTrackProbes.size).toBe(0);

    expect(bridge.sendMessage).toHaveBeenCalledWith({
      type: "track-topics-probe-done",
      requestId: "probe",
      unresolvedIndices: [],
      unresolvedLinks: {},
      unresolvedLinkLists: {},
      rateLimited: true,
    });
  });

  it("forwards page data only for the current page and publishes valid outlines", () => {
    const bridge = createBridge();

    bridge.send({
      type: "track-stream",
      pageUrl: "https://other.example",
      stream: {},
    });

    bridge.send({
      type: "page-subtitle-tracks",
      pageUrl: location.href,
      tracks: [],
    });

    expect(bridge.sendMessage).not.toHaveBeenCalled();

    bridge.send({
      type: "track-stream",
      pageUrl: location.href,
      stream: { url: "video" },
    });

    bridge.send({
      type: "page-subtitle-tracks",
      pageUrl: location.href,
      tracks: ["English"],
    });

    bridge.send({
      type: "page-topic-documents",
      pageUrl: location.href,
      documents: { markdown: "Notes" },
    });

    const outline = { title: "Course", topics: [] };

    bridge.send({ type: "track-outline", outline });
    expect(bridge.sendMessage).toHaveBeenCalledTimes(3);
    expect(bridge.publishTrackOutline).toHaveBeenCalledWith(outline, true);
  });
});
