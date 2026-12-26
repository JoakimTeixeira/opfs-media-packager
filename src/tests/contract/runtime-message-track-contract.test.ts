import { afterEach, describe, expect, it, vi } from "vitest";
import { outlineKey } from "../../background/session-keys.ts";
import type { TrackScan } from "../../background/types.ts";
import {
  buildValidTrackOutline,
  createRealRouterContext,
  TEST_EXTENSION_ID,
  TEST_EXTENSION_ORIGIN,
} from "../support/runtime-router-harness.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("runtime message track scan and probe contract", () => {
  it("enforces start-track-scan validation and persists TrackScan retrievable by get-track-scan", async () => {
    const router = createRealRouterContext();

    const extensionSender: chrome.runtime.MessageSender = {
      id: TEST_EXTENSION_ID,
      url: `${TEST_EXTENSION_ORIGIN}src/popup.html`,
    };

    const emptyScanOutcome = await router.dispatch(
      {
        type: "start-track-scan",
        sourceTabId: 4,
        outline: {
          title: "Empty Track",
          topics: [
            { id: "bad-1", url: "javascript:alert(1)" },
            { id: "bad-2", url: "http://127.0.0.1/topic" },
          ],
        },
      },
      extensionSender,
    );

    expect(emptyScanOutcome.response).toEqual({
      error: "No topic links were found on this track page.",
    });

    expect(router.runHeadlessTrackScan).not.toHaveBeenCalled();

    const validOutline = buildValidTrackOutline();

    const startOutcome = await router.dispatch(
      {
        type: "start-track-scan",
        sourceTabId: 4,
        outline: validOutline,
      },
      extensionSender,
    );

    const { scanId } = startOutcome.response as { scanId: string };

    expect(typeof scanId).toBe("string");
    expect(router.runHeadlessTrackScan).toHaveBeenCalledWith(scanId, 4);

    expect(router.tabsCreate).toHaveBeenCalledWith({
      url: `${TEST_EXTENSION_ORIGIN}src/track.html?scan=${scanId}`,
    });

    const getOutcome = await router.dispatch(
      { type: "get-track-scan", scanId },
      extensionSender,
    );

    const { scan } = getOutcome.response as { scan: TrackScan };

    expect(scan).toMatchObject({
      id: scanId,
      title: "Systems Track",
      status: "scanning",
      sourceTabId: 4,
      trackUrl: "https://training.example/courses/systems",
    });

    expect(scan.topics).toHaveLength(2);
  });

  it("enforces track-outline sender origin, top-frame, stale tab race, and outline-size preservation", async () => {
    const router = createRealRouterContext();
    const pageUrl = "https://training.example/courses/systems";

    router.tabUrls.set(8, pageUrl);

    const rejectedSenders: readonly {
      readonly message: Record<string, unknown>;
      readonly sender: chrome.runtime.MessageSender;
    }[] = [
      {
        message: {
          type: "track-outline",
          pageUrl,
          outline: buildValidTrackOutline(),
        },
        sender: {
          id: TEST_EXTENSION_ID,
          frameId: 1,
          url: pageUrl,
          tab: { id: 8 } as chrome.tabs.Tab,
        },
      },
      {
        message: {
          type: "track-outline",
          pageUrl: "https://other.example/courses/systems",
          outline: buildValidTrackOutline(),
        },
        sender: {
          id: TEST_EXTENSION_ID,
          frameId: 0,
          url: pageUrl,
          tab: { id: 8 } as chrome.tabs.Tab,
        },
      },
      {
        message: {
          type: "track-outline",
          pageUrl,
          outline: buildValidTrackOutline(),
        },
        sender: {
          id: "wrong-extension",
          frameId: 0,
          url: pageUrl,
          tab: { id: 8 } as chrome.tabs.Tab,
        },
      },
    ];

    for (const entry of rejectedSenders) {
      const outcome = await router.dispatch(entry.message, entry.sender);

      expect(outcome.responded).toBe(false);
    }

    expect(router.sessionStorage.data.has(outlineKey(8))).toBe(false);

    const validSender: chrome.runtime.MessageSender = {
      id: TEST_EXTENSION_ID,
      frameId: 0,
      url: pageUrl,
      tab: { id: 8 } as chrome.tabs.Tab,
    };

    const twoTopicOutline = buildValidTrackOutline();

    await router.dispatch(
      { type: "track-outline", pageUrl, outline: twoTopicOutline },
      validSender,
    );

    const storedInitial = router.sessionStorage.data.get(outlineKey(8)) as {
      topics: unknown[];
    };

    expect(storedInitial.topics).toHaveLength(2);

    await router.dispatch(
      {
        type: "track-outline",
        pageUrl,
        outline: {
          title: "Shrunk Outline",
          topics: [twoTopicOutline.topics[0]],
        },
      },
      validSender,
    );

    const afterSmallerOutline = router.sessionStorage.data.get(
      outlineKey(8),
    ) as { title: string; topics: unknown[] };

    expect(afterSmallerOutline.title).toBe("Systems Track");
    expect(afterSmallerOutline.topics).toHaveLength(2);

    router.tabUrls.set(8, "https://training.example/courses/other-track");

    await router.dispatch(
      {
        type: "track-outline",
        pageUrl,
        outline: {
          title: "Stale Navigation Outline",
          topics: [
            ...twoTopicOutline.topics,
            {
              id: "topic-3",
              url: "https://training.example/courses/systems/3",
              fileTitle: "03. Late",
            },
          ],
        },
      },
      validSender,
    );

    const afterStaleNavigation = router.sessionStorage.data.get(
      outlineKey(8),
    ) as { title: string; topics: unknown[] };

    expect(afterStaleNavigation.title).toBe("Systems Track");
    expect(afterStaleNavigation.topics).toHaveLength(2);
  });

  it("enforces page-direct-video main-frame privilege and URL safety boundaries", async () => {
    const router = createRealRouterContext();
    const pageUrl = "https://training.example/c/workshop/post";

    const rejectedCases: readonly {
      readonly url: unknown;
      readonly sender: chrome.runtime.MessageSender;
    }[] = [
      {
        url: "https://cdn.example/video.mp4",
        sender: {
          id: TEST_EXTENSION_ID,
          frameId: 1,
          url: pageUrl,
          tab: { id: 12 } as chrome.tabs.Tab,
        },
      },
      {
        url: "https://cdn.example/video.mp4",
        sender: {
          id: "wrong-extension",
          frameId: 0,
          url: pageUrl,
          tab: { id: 12 } as chrome.tabs.Tab,
        },
      },
      {
        url: "http://127.0.0.1/video.mp4",
        sender: {
          id: TEST_EXTENSION_ID,
          frameId: 0,
          url: pageUrl,
          tab: { id: 12 } as chrome.tabs.Tab,
        },
      },
      {
        url: "https://cdn.example/video.mp4",
        sender: {
          id: TEST_EXTENSION_ID,
          frameId: 0,
          url: "javascript:alert(1)",
          tab: { id: 12 } as chrome.tabs.Tab,
        },
      },
    ];

    for (const testCase of rejectedCases) {
      const outcome = await router.dispatch(
        { type: "page-direct-video", url: testCase.url },
        testCase.sender,
      );

      expect(outcome.response).toEqual({ ok: false });
    }

    expect(router.recordPageDirectVideo).not.toHaveBeenCalled();

    const acceptedOutcome = await router.dispatch(
      { type: "page-direct-video", url: "https://cdn.example/video.mp4" },
      {
        id: TEST_EXTENSION_ID,
        frameId: 0,
        url: pageUrl,
        tab: { id: 12 } as chrome.tabs.Tab,
      },
    );

    expect(acceptedOutcome.response).toEqual({ ok: true });

    expect(router.recordPageDirectVideo).toHaveBeenCalledWith(
      12,
      pageUrl,
      "https://cdn.example/video.mp4",
    );
  });
});
