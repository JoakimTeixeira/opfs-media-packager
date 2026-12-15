import { describe, expect, test, vi } from "vitest";
import { createRuntimeMessageHandlers } from "../../../content/runtime-messages.ts";

function createMessageHandlers() {
  return createRuntimeMessageHandlers({
    pendingMediaFetches: new Set<string>(),
    pendingTrackProbes: new Map(),
    openHiddenProbeFrame: vi.fn(() => true),
    navigateHiddenProbeFrame: vi.fn(() => true),
    closeHiddenProbeFrame: vi.fn(),
    reportPageLocation: vi.fn(),
    expandSidebarSections: vi.fn(() => false),
    reportTrackOutline: vi.fn(() => undefined),
    reportTracks: vi.fn(),
    reportEmbedPlayerIframes: vi.fn(),
    findLinkedVideoInPage: vi.fn(() => ({ ok: false as const })),
    collectPageSubtitleTracks: vi.fn(() => []),
    extractTopicCompanionDocumentsFromDom: vi.fn(() => null),
    currentPageHeading: vi.fn(() => "Request validation"),
    clickSidebarTopic: vi.fn(async () => ({ ok: true })),
    collectDomDirectVideoUrl: vi.fn(() => ""),
  });
}

describe("content script runtime message routing", () => {
  test("should reject malformed hidden-frame requests without opening a frame", () => {
    const handlers = createMessageHandlers();
    const sendResponse = vi.fn();

    expect(
      handlers["open-hidden-probe-frame"]?.(
        { type: "open-hidden-probe-frame", probeId: 17, url: "" },
        sendResponse,
      ),
    ).toBeUndefined();

    expect(sendResponse).not.toHaveBeenCalled();
  });

  test("should reply synchronously for a valid hidden-frame request", () => {
    const handlers = createMessageHandlers();
    const sendResponse = vi.fn();

    expect(
      handlers["open-hidden-probe-frame"]?.(
        {
          type: "open-hidden-probe-frame",
          probeId: "probe-a",
          url: "https://academy.example.test/c/course-a/lessons/intro",
        },
        sendResponse,
      ),
    ).toBeUndefined();

    expect(sendResponse).toHaveBeenCalledWith({ ok: true });
  });

  test("should reject unsupported media response types", () => {
    const handlers = createMessageHandlers();

    expect(
      handlers["fetch-media-from-page"]?.(
        {
          type: "fetch-media-from-page",
          requestId: "request-a",
          url: "https://media.example.test/stream.m3u8",
          responseType: "html",
        },
        vi.fn(),
      ),
    ).toBeUndefined();
  });
});
