import { afterEach, describe, expect, it, vi } from "vitest";
import { createExistingDownloadIndexService } from "../../app/existing-download-index.ts";

type EvictionDelta = {
  readonly id: number;
  readonly exists?: { readonly current: boolean };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function createChromeEvictionMock(
  search: () => Promise<readonly Record<string, unknown>[]>,
) {
  const listeners = new Set<(delta: EvictionDelta) => void>();

  vi.stubGlobal("chrome", {
    downloads: {
      search,
      onChanged: {
        addListener: (listener: (delta: EvictionDelta) => void) =>
          listeners.add(listener),
        removeListener: (listener: (delta: EvictionDelta) => void) =>
          listeners.delete(listener),
      },
    },
  });

  const emitEviction = (id: number): void => {
    for (const listener of listeners) {
      listener({ id, exists: { current: false } });
    }
  };

  return { listeners, emitEviction };
}

describe("existing download eviction debouncing", () => {
  it("drops files evicted immediately during quick load and never re-adds them on background refresh", async () => {
    vi.useFakeTimers();

    const initialItems = [
      {
        id: 1,
        filename: "C:/Downloads/Course/Section/One.mp4",
        state: "complete",
        exists: true,
      },
      {
        id: 2,
        filename: "C:/Downloads/Course/Section/Two.mp4",
        state: "complete",
        exists: true,
      },
    ];

    const search = vi
      .fn()
      .mockResolvedValueOnce(initialItems)
      .mockResolvedValueOnce([initialItems[1]])
      .mockResolvedValue(initialItems);

    const { emitEviction } = createChromeEvictionMock(search);

    const appState = {
      downloadSubfolder: "Course",
      trackExistingDownloads: null as Set<string> | null,
      trackExistingDownloadPathsById: new Map<number, string>(),
    };

    const service = createExistingDownloadIndexService({
      appState,
      currentDownloadSubfolder: () => "Course",
      setStatus: vi.fn(),
    });

    const quickPending = service.loadExistingDownloadsIndex(["Section"], {
      quick: true,
    });

    await vi.runAllTimersAsync();
    appState.trackExistingDownloads = await quickPending;

    expect(service.isAlreadyDownloadedFile("One.mp4", "Course/Section")).toBe(
      false,
    );

    expect(service.isAlreadyDownloadedFile("Two.mp4", "Course/Section")).toBe(
      true,
    );

    const unsubscribe = service.subscribeExistingDownloadEvictions();
    const refresh = service.refreshExistingDownloadsInBackground(["Section"]);

    emitEviction(2);
    await vi.runAllTimersAsync();

    expect(await refresh.promise).toBe(1);

    expect(service.isAlreadyDownloadedFile("Two.mp4", "Course/Section")).toBe(
      false,
    );

    unsubscribe();
  });

  it("waits for multiple staggered eviction events before settling the quick search", async () => {
    vi.useFakeTimers();

    const initialItems = [
      {
        id: 10,
        filename: "C:/Downloads/Course/Section/Alpha.mp4",
        state: "complete",
        exists: true,
      },
      {
        id: 11,
        filename: "C:/Downloads/Course/Section/Beta.mp4",
        state: "complete",
        exists: true,
      },
    ];

    const search = vi
      .fn()
      .mockResolvedValueOnce(initialItems)
      .mockResolvedValueOnce([]);

    const { emitEviction } = createChromeEvictionMock(search);

    const appState = {
      downloadSubfolder: "Course",
      trackExistingDownloads: null as Set<string> | null,
      trackExistingDownloadPathsById: new Map<number, string>(),
    };

    const service = createExistingDownloadIndexService({
      appState,
      currentDownloadSubfolder: () => "Course",
      setStatus: vi.fn(),
    });

    const quickPending = service.loadExistingDownloadsIndex(["Section"], {
      quick: true,
    });

    await vi.advanceTimersByTimeAsync(50);
    emitEviction(10);
    await vi.advanceTimersByTimeAsync(200);
    emitEviction(11);
    await vi.advanceTimersByTimeAsync(150);
    // Debounce timer should still be waiting (300ms after second eviction)
    expect(search).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(200);
    const result = await quickPending;

    expect(search).toHaveBeenCalledTimes(2);
    expect(result.size).toBe(0);
  });
});
