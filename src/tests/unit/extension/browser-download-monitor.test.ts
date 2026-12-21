import { afterEach, expect, test, vi } from "vitest";
import { waitForBrowserDownload } from "../../../browser-download-monitor.ts";

function downloadsMock(
  search: () => Promise<Partial<chrome.downloads.DownloadItem>[]>,
) {
  const state: { listener?: (delta: chrome.downloads.DownloadDelta) => void } =
    {};

  const removeListener = vi.fn(() => {
    state.listener = undefined;
  });

  const cancel = vi.fn().mockResolvedValue(undefined);

  const emit = (delta: chrome.downloads.DownloadDelta) =>
    state.listener?.(delta);

  vi.stubGlobal("chrome", {
    downloads: {
      search: vi.fn(search),
      cancel,
      onChanged: {
        addListener: (callback: typeof state.listener) => {
          state.listener = callback;
        },
        removeListener,
      },
    },
  });

  return { emit, removeListener, cancel };
}

afterEach(() => vi.unstubAllGlobals());

test("should observe completion while checking the initial download state", async () => {
  const api = downloadsMock(async () => {
    api.emit({ id: 7, state: { current: "complete" } });

    return [{ id: 7, state: "in_progress" }];
  });

  await expect(waitForBrowserDownload(7)).resolves.toMatchObject({
    id: 7,
    state: { current: "complete" },
  });

  expect(api.removeListener).toHaveBeenCalledOnce();
});

test("should resolve when the download completed before observation began", async () => {
  const api = downloadsMock(async () => [{ id: 7, state: "complete" }]);

  await expect(waitForBrowserDownload(7)).resolves.toMatchObject({
    id: 7,
    state: "complete",
  });

  expect(api.removeListener).toHaveBeenCalledOnce();
});

test("should reject an interrupted download and remove its listener", async () => {
  const api = downloadsMock(async () => [{ id: 7, state: "interrupted" }]);

  await expect(waitForBrowserDownload(7)).rejects.toThrow("Chrome interrupted");
  expect(api.removeListener).toHaveBeenCalledOnce();
});

test("should report byte progress for an active browser download", async () => {
  const api = downloadsMock(async () => [{ id: 7, state: "in_progress" }]);
  const reports: number[][] = [];

  const download = waitForBrowserDownload(7, undefined, (received, total) => {
    reports.push([received, total]);
  });

  await Promise.resolve();

  api.emit({
    id: 7,
    bytesReceived: { current: 25, previous: 0 },
    totalBytes: { current: 100, previous: 0 },
  } as chrome.downloads.DownloadDelta);

  api.emit({ id: 7, state: { current: "complete" } });

  await expect(download).resolves.toMatchObject({
    state: { current: "complete" },
  });

  expect(reports).toEqual([[25, 100]]);
});

test("should cancel a download when its signal is already aborted", async () => {
  const api = downloadsMock(async () => []);
  const controller = new AbortController();

  controller.abort();

  await expect(
    waitForBrowserDownload(7, controller.signal),
  ).rejects.toMatchObject({ name: "AbortError" });

  expect(api.cancel).toHaveBeenCalledWith(7);
  expect(api.removeListener).toHaveBeenCalledOnce();
});

test("should remove the listener when the initial state lookup fails", async () => {
  const api = downloadsMock(async () => {
    throw new Error("lookup failed");
  });

  await expect(waitForBrowserDownload(7)).rejects.toThrow("lookup failed");
  expect(api.removeListener).toHaveBeenCalledOnce();
});

test("should poll progress for large active downloads and preserve totalBytes across partial deltas", async () => {
  vi.useFakeTimers();

  const snapshots: Partial<chrome.downloads.DownloadItem>[] = [
    { id: 9, state: "in_progress", bytesReceived: 100, totalBytes: 1000 },
    { id: 9, state: "in_progress", bytesReceived: 600, totalBytes: 0 },
    { id: 9, state: "complete", bytesReceived: 1000, totalBytes: 1000 },
  ];

  const pollState = { index: 0 };

  const api = downloadsMock(async () => {
    const item = snapshots[Math.min(pollState.index, snapshots.length - 1)];

    pollState.index += 1;

    return [item];
  });

  const reports: number[][] = [];

  const download = waitForBrowserDownload(9, undefined, (received, total) => {
    reports.push([received, total]);
  });

  await Promise.resolve();

  api.emit({
    id: 9,
    bytesReceived: { current: 250, previous: 100 },
  } as chrome.downloads.DownloadDelta);

  await vi.advanceTimersByTimeAsync(1500);
  await vi.advanceTimersByTimeAsync(1500);

  await expect(download).resolves.toMatchObject({ id: 9, state: "complete" });
  expect(api.removeListener).toHaveBeenCalledOnce();

  expect(reports).toEqual([
    [100, 1000],
    [250, 1000],
    [600, 1000],
    [1000, 1000],
  ]);

  vi.useRealTimers();
});
