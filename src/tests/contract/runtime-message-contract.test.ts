import { afterEach, describe, expect, it, vi } from "vitest";
import { registerRuntimeMessageRouter } from "../../background/runtime-message-router.ts";
import {
  createRealRouterContext,
  createStubHandlerRecord,
  EXTENSION_ONLY_MESSAGE_TYPES,
  TEST_EXTENSION_ID,
  TEST_EXTENSION_ORIGIN,
} from "../support/runtime-router-harness.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("runtime message router contract", () => {
  it("enforces the extensionOnlyMessages privilege boundary across all 18 message types", async () => {
    const listeners: ((
      message: unknown,
      sender: chrome.runtime.MessageSender,
      sendResponse: (response?: unknown) => void,
    ) => boolean | undefined)[] = [];

    const authorizeDownloadMedia = vi.fn(async () => {});
    const tabsUpdate = vi.fn(async () => ({}) as chrome.tabs.Tab);

    vi.stubGlobal("chrome", {
      runtime: {
        id: TEST_EXTENSION_ID,
        onMessage: {
          addListener: (listener: (typeof listeners)[number]) => {
            listeners.push(listener);
          },
        },
      },
      tabs: { update: tabsUpdate },
    });

    const detection = createStubHandlerRecord([
      "list-detections",
      "clear-detections",
    ]);

    const downloadRequests = createStubHandlerRecord([
      "open-download",
      "register-download-target",
      "release-download-target",
      "take-download-request",
      "fetch-source-media",
    ]);

    const trackScans = createStubHandlerRecord([
      "start-track-scan",
      "get-track-scan",
    ]);

    const trackDownloads = createStubHandlerRecord([
      "open-track-download",
      "take-track-download",
      "refresh-embed-stream",
      "complete-track-download-topic",
      "update-track-download-preferences",
      "export-diagram-svg",
      "export-slides-pdf",
    ]);

    registerRuntimeMessageRouter({
      detection: detection.handlers,
      downloadRequests: downloadRequests.handlers,
      frameDocuments: {},
      trackProbes: {},
      trackScans: trackScans.handlers,
      trackDownloads: trackDownloads.handlers,
      extensionOrigin: TEST_EXTENSION_ORIGIN,
      authorizeDownloadMedia,
    });

    const listener = listeners[0];

    const untrustedSenders: readonly chrome.runtime.MessageSender[] = [
      { id: TEST_EXTENSION_ID, url: "https://training.example/courses/a" },
      {
        id: "foreign-extension-id",
        url: `${TEST_EXTENSION_ORIGIN}src/popup.html`,
      },
      { id: TEST_EXTENSION_ID },
      {},
    ];

    for (const messageType of EXTENSION_ONLY_MESSAGE_TYPES) {
      for (const sender of untrustedSenders) {
        const sendResponse = vi.fn();

        const returnValue = listener(
          { type: messageType },
          sender,
          sendResponse,
        );

        expect(returnValue).toBeUndefined();

        expect(sendResponse).toHaveBeenCalledWith({
          error: "Untrusted extension message.",
        });
      }
    }

    expect(detection.spy).not.toHaveBeenCalled();
    expect(downloadRequests.spy).not.toHaveBeenCalled();
    expect(trackScans.spy).not.toHaveBeenCalled();
    expect(trackDownloads.spy).not.toHaveBeenCalled();
    expect(authorizeDownloadMedia).not.toHaveBeenCalled();
    expect(tabsUpdate).not.toHaveBeenCalled();

    const trustedSender: chrome.runtime.MessageSender = {
      id: TEST_EXTENSION_ID,
      url: `${TEST_EXTENSION_ORIGIN}src/popup.html`,
      tab: { id: 7 } as chrome.tabs.Tab,
    };

    for (const messageType of EXTENSION_ONLY_MESSAGE_TYPES) {
      const sendResponse = vi.fn();

      listener(
        {
          type: messageType,
          url: "https://media.example/master.m3u8",
          keepAlive: true,
        },
        trustedSender,
        sendResponse,
      );

      if (
        messageType !== "authorize-download-media" &&
        messageType !== "set-download-tab-keepalive"
      ) {
        expect(sendResponse).toHaveBeenCalledWith({ dispatched: messageType });
      }
    }

    expect(detection.spy).toHaveBeenCalledTimes(2);
    expect(downloadRequests.spy).toHaveBeenCalledTimes(5);
    expect(trackScans.spy).toHaveBeenCalledTimes(2);
    expect(trackDownloads.spy).toHaveBeenCalledTimes(7);
    expect(authorizeDownloadMedia).toHaveBeenCalledOnce();
    expect(tabsUpdate).toHaveBeenCalledWith(7, { autoDiscardable: false });
  });

  it("ignores malformed non-object payloads, missing or non-string types, and unknown message types", async () => {
    const router = createRealRouterContext();

    const malformedPayloads: readonly unknown[] = [
      null,
      undefined,
      "list-detections",
      42,
      true,
      [{ type: "list-detections" }],
      {},
      { type: 123 },
      { type: null },
      { type: "__proto__" },
      { type: "constructor" },
      { type: "unknown-runtime-message" },
    ];

    for (const payload of malformedPayloads) {
      const outcome = await router.dispatch(payload, {
        id: TEST_EXTENSION_ID,
        url: `${TEST_EXTENSION_ORIGIN}src/popup.html`,
      });

      expect(outcome.responded).toBe(false);
    }
  });

  it("enforces the authorize-download-media URL safety boundary", async () => {
    const router = createRealRouterContext();

    const trustedSender: chrome.runtime.MessageSender = {
      id: TEST_EXTENSION_ID,
      url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
    };

    const unsafeUrls: readonly unknown[] = [
      "",
      123,
      "javascript:alert(1)",
      "file:///etc/passwd",
      "http://127.0.0.1/video.m3u8",
      "http://10.0.0.5/video.m3u8",
      "http://localhost/video.m3u8",
      "https://user:secret@media.example/video.m3u8",
    ];

    for (const unsafeUrl of unsafeUrls) {
      const outcome = await router.dispatch(
        { type: "authorize-download-media", url: unsafeUrl },
        trustedSender,
      );

      expect(outcome.response).toEqual({ ok: false });
    }

    expect(router.authorizeDownloadMedia).not.toHaveBeenCalled();

    const validOutcome = await router.dispatch(
      {
        type: "authorize-download-media",
        url: "https://media.example/master.m3u8",
        sourceUrl: "http://127.0.0.1/ignored",
      },
      trustedSender,
    );

    expect(validOutcome.response).toEqual({ ok: true });

    expect(router.authorizeDownloadMedia).toHaveBeenCalledWith({
      url: "https://media.example/master.m3u8",
      sourceUrl: "",
    });
  });

  it("enforces the set-download-tab-keepalive tab-ID contract", async () => {
    const router = createRealRouterContext();
    const extensionUrl = `${TEST_EXTENSION_ORIGIN}src/index.html`;

    const invalidSenders: readonly chrome.runtime.MessageSender[] = [
      { id: TEST_EXTENSION_ID, url: extensionUrl },
      { id: TEST_EXTENSION_ID, url: extensionUrl, tab: {} as chrome.tabs.Tab },
      {
        id: TEST_EXTENSION_ID,
        url: extensionUrl,
        tab: { id: -1 } as chrome.tabs.Tab,
      },
      {
        id: TEST_EXTENSION_ID,
        url: extensionUrl,
        tab: { id: 1.5 } as chrome.tabs.Tab,
      },
    ];

    for (const sender of invalidSenders) {
      const outcome = await router.dispatch(
        { type: "set-download-tab-keepalive", keepAlive: true },
        sender,
      );

      expect(outcome.response).toEqual({ ok: false });
    }

    expect(router.tabsUpdate).not.toHaveBeenCalled();

    const validSender: chrome.runtime.MessageSender = {
      id: TEST_EXTENSION_ID,
      url: extensionUrl,
      tab: { id: 14 } as chrome.tabs.Tab,
    };

    const enableKeepAlive = await router.dispatch(
      { type: "set-download-tab-keepalive", keepAlive: true },
      validSender,
    );

    expect(enableKeepAlive.response).toEqual({ ok: true });

    expect(router.tabsUpdate).toHaveBeenCalledWith(14, {
      autoDiscardable: false,
    });

    const disableKeepAlive = await router.dispatch(
      { type: "set-download-tab-keepalive", keepAlive: false },
      validSender,
    );

    expect(disableKeepAlive.response).toEqual({ ok: true });

    expect(router.tabsUpdate).toHaveBeenCalledWith(14, {
      autoDiscardable: true,
    });
  });

  it("enforces the open-download to chrome.storage.session to take-download-request one-shot handoff contract", async () => {
    const router = createRealRouterContext();

    const extensionSender: chrome.runtime.MessageSender = {
      id: TEST_EXTENSION_ID,
      url: `${TEST_EXTENSION_ORIGIN}src/popup.html`,
    };

    const invalidOpen = await router.dispatch(
      {
        type: "open-download",
        download: {
          url: "http://127.0.0.1/master.m3u8",
          selectedQualityUrl: "https://media.example/720p/video.m3u8",
        },
      },
      extensionSender,
    );

    expect(invalidOpen.response).toEqual({ error: "Invalid media URL." });
    expect(router.sessionStorage.data.size).toBe(0);

    const openOutcome = await router.dispatch(
      {
        type: "open-download",
        download: {
          url: "https://media.example/master.m3u8",
          selectedQualityUrl: "https://media.example/720p/video.m3u8",
          title: "Contract Download",
          sourceUrl: "https://training.example/courses/systems/1",
          sourceTabId: 5,
          downloadMode: "all",
          outputFormat: "mkv",
          segmentConcurrency: 6,
          autoStart: true,
        },
      },
      extensionSender,
    );

    expect(openOutcome.response).toEqual({ ok: true });
    expect(router.authorizeDownloadMedia).toHaveBeenCalledOnce();
    expect(router.tabsCreate).toHaveBeenCalledOnce();

    const [createdTabArgument] = router.tabsCreate.mock.calls[0] as [
      { url: string },
    ];

    const downloadRequestId = new URL(createdTabArgument.url).searchParams.get(
      "download-request",
    );

    expect(downloadRequestId).toBeTruthy();

    const storedRecord = router.sessionStorage.data.get(
      `download-request:${downloadRequestId}`,
    );

    expect(Object.isFrozen(storedRecord)).toBe(true);

    const firstTake = await router.dispatch(
      { type: "take-download-request", downloadRequestId },
      extensionSender,
    );

    expect(firstTake.response).toEqual({
      download: expect.objectContaining({
        url: "https://media.example/master.m3u8",
        selectedQualityUrl: "https://media.example/720p/video.m3u8",
        outputFormat: "mkv",
        segmentConcurrency: 6,
        autoStart: true,
      }),
    });

    const secondTake = await router.dispatch(
      { type: "take-download-request", downloadRequestId },
      extensionSender,
    );

    expect(secondTake.response).toEqual({
      download: expect.objectContaining({
        autoStart: false,
      }),
    });
  });
});
