// @vitest-environment happy-dom

import { afterEach, expect, test, vi } from "vitest";
import { loadPage } from "./__mocks__/page.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("should show an empty state for a tab with no detected streams", async () => {
  vi.useFakeTimers();
  loadPage("popup.html");
  const sendMessage = vi.fn(async () => ({ streams: [] }));

  vi.stubGlobal("chrome", {
    tabs: {
      query: vi.fn(async () => [
        { id: 42, url: "https://training.example/lesson" },
      ]),
      sendMessage: vi.fn(async () => ({})),
    },
    runtime: { sendMessage },
    storage: {
      local: {
        get: vi.fn(async (defaults: unknown) => defaults),
        set: vi.fn(),
      },
    },
  });

  await import("../../../popup.ts");

  expect(document.querySelector("#site")?.textContent).toBe("training.example");

  expect(document.querySelector("#list")?.textContent).toContain(
    "No HLS manifest detected",
  );

  expect(sendMessage).toHaveBeenCalledWith({
    type: "list-detections",
    tabId: 42,
  });
});

test("should keep the latest Track and video and use their page when a previous refresh finishes late", async () => {
  vi.resetModules();
  vi.useFakeTimers();
  loadPage("popup.html");
  const initialUrl = "https://training.example/c/first-track";
  const currentUrl = "https://learning.example/c/second-track";
  const previousRefresh = { finish: (_snapshot: unknown) => {} };

  const pendingRefresh = new Promise((resolve) => {
    previousRefresh.finish = resolve;
  });

  const currentManifest = "https://media.example/second/master.m3u8";

  const detections = (pageUrl: string, title: string, manifest: string) => ({
    pageUrl,
    trackOutline: { title: `${title} Track`, topics: [{ url: pageUrl }] },
    streams: [
      {
        url: manifest,
        sourceUrl: pageUrl,
        title: `${title} Topic`,
        host: "media.example",
        qualityOptions: [{ url: manifest, label: "720p" }],
        subtitles: [],
      },
    ],
  });

  const listDetections = vi
    .fn()
    .mockResolvedValueOnce(
      detections(
        initialUrl,
        "First",
        "https://media.example/first/master.m3u8",
      ),
    )
    .mockReturnValueOnce(pendingRefresh)
    .mockResolvedValue(detections(currentUrl, "Second", currentManifest));

  const sendMessage = vi.fn(async (message: { type: string }) =>
    message.type === "list-detections" ? listDetections() : { ok: false },
  );

  vi.stubGlobal("chrome", {
    tabs: {
      query: async () => [{ id: 42, url: initialUrl }],
      sendMessage: async () => ({}),
    },
    runtime: { sendMessage },
    storage: {
      local: {
        get: async (defaults: unknown) => defaults,
        set: async () => {},
      },
    },
  });

  await import("../../../popup.ts");
  await vi.advanceTimersByTimeAsync(1500);

  expect(document.querySelector(".track-title")?.textContent).toBe(
    "Second Track",
  );

  expect(document.querySelector(".item .title")?.textContent).toBe(
    "Second Topic",
  );

  document.querySelector<HTMLButtonElement>(".download")?.click();
  await vi.advanceTimersByTimeAsync(0);

  expect.soft(sendMessage).toHaveBeenLastCalledWith({
    type: "open-download",
    download: expect.objectContaining({
      sourceUrl: currentUrl,
      url: currentManifest,
    }),
  });

  previousRefresh.finish(
    detections(initialUrl, "First", "https://media.example/first/master.m3u8"),
  );

  await vi.advanceTimersByTimeAsync(0);

  expect(document.querySelector(".track-title")?.textContent).toBe(
    "Second Track",
  );

  expect(document.querySelector(".item .title")?.textContent).toBe(
    "Second Topic",
  );
});

test("should refresh on tab updates and retry when list-detections returns null during navigation", async () => {
  vi.resetModules();
  vi.useFakeTimers();
  loadPage("popup.html");
  const initialUrl = "https://training.example/c/first-track";
  const nextUrl = "https://training.example/c/second-track";

  const tabListeners: Array<
    (
      tabId: number,
      changeInfo: { readonly url?: string; readonly status?: string },
    ) => void
  > = [];

  const detections = (pageUrl: string, title: string) => ({
    pageUrl,
    trackOutline: { title: `${title} Track`, topics: [{ url: pageUrl }] },
    streams: [
      {
        url: `https://media.example/${title.toLowerCase()}/master.m3u8`,
        sourceUrl: pageUrl,
        title: `${title} Topic`,
        host: "media.example",
        qualityOptions: [
          {
            url: `https://media.example/${title.toLowerCase()}/720p.m3u8`,
            label: "720p",
          },
        ],
        subtitles: [],
      },
    ],
  });

  const listDetections = vi
    .fn()
    .mockResolvedValueOnce(detections(initialUrl, "First"))
    .mockResolvedValueOnce(null)
    .mockResolvedValue(detections(nextUrl, "Next"));

  const sendMessage = vi.fn(async (message: { type: string }) =>
    message.type === "list-detections" ? listDetections() : { ok: false },
  );

  vi.stubGlobal("chrome", {
    tabs: {
      query: async () => [{ id: 42, url: initialUrl }],
      sendMessage: async () => ({}),
      onUpdated: {
        addListener(
          listener: (
            tabId: number,
            changeInfo: { readonly url?: string; readonly status?: string },
          ) => void,
        ) {
          tabListeners.push(listener);
        },
      },
    },
    runtime: { sendMessage },
    storage: {
      local: {
        get: async (defaults: unknown) => defaults,
        set: async () => {},
      },
    },
  });

  await import("../../../popup.ts");

  expect(document.querySelector(".track-title")?.textContent).toBe(
    "First Track",
  );

  tabListeners[0]?.(99, { url: "https://other.example/ignored" });
  tabListeners[0]?.(42, { url: nextUrl });
  await vi.advanceTimersByTimeAsync(150);

  expect(document.querySelector(".track-title")?.textContent).toBe(
    "Next Track",
  );

  expect(document.querySelector(".item .title")?.textContent).toBe(
    "Next Topic",
  );
});
