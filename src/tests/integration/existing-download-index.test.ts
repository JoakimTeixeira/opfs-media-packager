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
