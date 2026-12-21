import { afterEach, describe, expect, it, vi } from "vitest";
import { createExistingDownloadIndexService } from "../../app/existing-download-index.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("existing Chrome downloads", () => {
  it("indexes files and evicts files removed from disk", async () => {
    vi.useFakeTimers();

    const listeners = new Set<
      (delta: { id: number; exists?: { current: boolean } }) => void
    >();

    const search = vi.fn(async () => [
      {
        id: 12,
        filename: "C:\\Downloads\\Course\\Section\\Video.mp4",
        state: "complete",
        exists: true,
      },
    ]);

    vi.stubGlobal("chrome", {
      downloads: {
        search,
        onChanged: {
          addListener: (
            listener: (delta: {
              id: number;
              exists?: { current: boolean };
            }) => void,
          ) => listeners.add(listener),
          removeListener: (
            listener: (delta: {
              id: number;
              exists?: { current: boolean };
            }) => void,
          ) => listeners.delete(listener),
        },
      },
    });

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

    const pending = service.loadExistingDownloadsIndex(["Section"], {
      quick: true,
    });

    await vi.runAllTimersAsync();
    appState.trackExistingDownloads = await pending;

    expect(service.isAlreadyDownloadedFile("Video.mp4", "Course/Section")).toBe(
      true,
    );

    const unsubscribe = service.subscribeExistingDownloadEvictions();

    for (const listener of listeners) {
      listener({ id: 12, exists: { current: false } });
    }

    expect(service.isAlreadyDownloadedFile("Video.mp4", "Course/Section")).toBe(
      false,
    );

    unsubscribe();
    expect(listeners.size).toBe(0);
    service.recordDownloadedRelativePath("Course/Section/New.mp4");

    expect(service.isAlreadyDownloadedFile("New.mp4", "Course/Section")).toBe(
      true,
    );
  });

  it("continues with an empty index if Chrome search fails", async () => {
    vi.stubGlobal("chrome", {
      downloads: {
        search: async () => {
          throw new Error("Unavailable");
        },
      },
    });

    const appState = {
      downloadSubfolder: "Course",
      trackExistingDownloads: null,
      trackExistingDownloadPathsById: new Map<number, string>(),
    };

    const service = createExistingDownloadIndexService({
      appState,
      currentDownloadSubfolder: () => "Course",
      setStatus: vi.fn(),
    });

    expect(
      await service.loadExistingDownloadsIndex([], { quick: true }),
    ).toEqual(new Set());

    expect(appState.trackExistingDownloadPathsById.size).toBe(0);
  });
});

describe("existing download index recovery", () => {
  it("retries searches without query terms when Chrome rejects a scoped search", async () => {
    vi.useFakeTimers();

    const search = vi
      .fn()
      .mockRejectedValueOnce(new Error("Unsupported query"))
      .mockResolvedValue([
        {
          id: 8,
          filename: "C:/Downloads/Course/Video.mp4",
          state: "complete",
          exists: true,
        },
      ]);

    vi.stubGlobal("chrome", { downloads: { search } });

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

    const pending = service.loadExistingDownloadsIndex();

    await vi.runAllTimersAsync();
    expect((await pending).size).toBe(1);

    expect(search).toHaveBeenNthCalledWith(2, {
      state: "complete",
      exists: true,
      limit: 0,
    });

    expect(search).toHaveBeenCalledTimes(3);
  });

  it("removes invalidated downloads and ignores unrelated changes", async () => {
    vi.useFakeTimers();

    const events: {
      listener?: (delta: { id: number; state?: { current: string } }) => void;
    } = {};

    const removeListener = vi.fn();

    vi.stubGlobal("chrome", {
      downloads: {
        search: async () => [
          {
            id: 8,
            filename: "C:/Downloads/Course/Video.mp4",
            state: "complete",
            exists: true,
          },
        ],
        onChanged: {
          addListener: (callback: NonNullable<typeof events.listener>) => {
            events.listener = callback;
          },
          removeListener,
        },
      },
    });

    const appState = {
      downloadSubfolder: "Course",
      trackExistingDownloads: null as Set<string> | null,
      trackExistingDownloadPathsById: new Map<number, string>(),
    };

    const status = vi.fn();

    const service = createExistingDownloadIndexService({
      appState,
      currentDownloadSubfolder: () => "Course",
      setStatus: status,
    });

    const pending = service.loadExistingDownloadsIndex([], {});

    await vi.runAllTimersAsync();
    appState.trackExistingDownloads = await pending;
    const unsubscribe = service.subscribeExistingDownloadEvictions();

    removeListener.mockClear();
    events.listener?.({ id: 99, state: { current: "interrupted" } });
    events.listener?.({ id: 8, state: { current: "complete" } });
    expect(service.isAlreadyDownloadedFile("Video.mp4")).toBe(true);
    events.listener?.({ id: 8, state: { current: "interrupted" } });
    expect(service.isAlreadyDownloadedFile("Video.mp4")).toBe(false);
    expect(status).toHaveBeenCalledOnce();
    unsubscribe();
    expect(removeListener).toHaveBeenCalledOnce();
  });

  it("handles absent Chrome download events and empty searches", async () => {
    vi.stubGlobal("chrome", { downloads: { search: async () => [] } });

    const appState = {
      downloadSubfolder: "",
      trackExistingDownloads: null,
      trackExistingDownloadPathsById: new Map<number, string>(),
    };

    const service = createExistingDownloadIndexService({
      appState,
      currentDownloadSubfolder: () => "",
      setStatus: vi.fn(),
    });

    expect(await service.loadExistingDownloadsIndex()).toEqual(new Set());
    expect(service.isAlreadyDownloadedFile("missing.mp4")).toBe(false);
    expect(() => service.subscribeExistingDownloadEvictions()()).not.toThrow();
    expect(() => service.recordDownloadedRelativePath("")).not.toThrow();
  });

  it("refreshes existing downloads silently in the background and respects cancellation", async () => {
    vi.useFakeTimers();

    const search = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: 1,
          filename: "C:/Downloads/Course/Section/Old.mp4",
          state: "complete",
          exists: true,
        },
      ])
      .mockResolvedValue([]);

    vi.stubGlobal("chrome", { downloads: { search } });

    const appState = {
      downloadSubfolder: "Course",
      trackExistingDownloads: new Set(["c:/downloads/course/section/old.mp4"]),
      trackExistingDownloadPathsById: new Map([
        [1, "c:/downloads/course/section/old.mp4"],
      ]),
    };

    const setStatus = vi.fn();

    const service = createExistingDownloadIndexService({
      appState,
      currentDownloadSubfolder: () => "Course",
      setStatus,
    });

    const firstRefresh = service.refreshExistingDownloadsInBackground([
      "Section",
    ]);

    await vi.runAllTimersAsync();
    expect(await firstRefresh.promise).toBe(1);
    expect(setStatus).not.toHaveBeenCalled();
    expect(appState.trackExistingDownloads.size).toBe(0);

    appState.trackExistingDownloads.add("c:/downloads/course/section/keep.mp4");

    const secondRefresh = service.refreshExistingDownloadsInBackground([
      "Section",
    ]);

    secondRefresh.cancel();
    await vi.runAllTimersAsync();
    expect(await secondRefresh.promise).toBe(0);
    expect(appState.trackExistingDownloads.size).toBe(1);
  });

  it("finds active in-progress Chrome downloads matching the target path", async () => {
    const search = vi.fn(async () => [
      {
        id: 44,
        filename: "C:\\Downloads\\Course\\Section\\Large.mp4",
        state: "in_progress",
      },
    ]);

    vi.stubGlobal("chrome", { downloads: { search } });

    const appState = {
      downloadSubfolder: "Course",
      trackExistingDownloads: null,
      trackExistingDownloadPathsById: new Map<number, string>(),
    };

    const service = createExistingDownloadIndexService({
      appState,
      currentDownloadSubfolder: () => "Course",
      setStatus: vi.fn(),
    });

    const match = await service.findInProgressDownload(
      "Large.mp4",
      "Course/Section",
    );

    expect(match).toEqual({
      id: 44,
      filename: "C:\\Downloads\\Course\\Section\\Large.mp4",
    });

    expect(search).toHaveBeenCalledWith({ state: "in_progress", limit: 0 });
  });
});
