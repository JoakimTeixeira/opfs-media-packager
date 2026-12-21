import { describe, expect, it, vi } from "vitest";
import { syncTrackExistingDownloadsForTopic } from "../../../app/track-existing-sync.ts";

describe("syncTrackExistingDownloadsForTopic", () => {
  it("skips re-querying Chrome downloads for an already-settled root", async () => {
    const loadExistingDownloadsIndex = vi.fn(async () => new Set<string>());

    const appState = {
      trackExistingDownloads: new Set(["downloads/course/1.1 intro.mp4"]),
    };

    const settledRoots = new Set(["course"]);

    await syncTrackExistingDownloadsForTopic({
      appState,
      folderPath: ["Course", "Section 1"],
      settledRoots,
      loadExistingDownloadsIndex,
    });

    expect(loadExistingDownloadsIndex).not.toHaveBeenCalled();

    expect(
      appState.trackExistingDownloads.has("downloads/course/1.1 intro.mp4"),
    ).toBe(true);
  });

  it("quick-merges an unseen root without dropping previously recorded paths", async () => {
    const loadExistingDownloadsIndex = vi.fn(
      async () => new Set(["downloads/bonus/2.1 extra.pdf"]),
    );

    const appState = {
      trackExistingDownloads: new Set(["downloads/course/1.1 intro.mp4"]),
    };

    const settledRoots = new Set(["course"]);

    await syncTrackExistingDownloadsForTopic({
      appState,
      folderPath: ["Bonus"],
      settledRoots,
      loadExistingDownloadsIndex,
    });

    expect(loadExistingDownloadsIndex).toHaveBeenCalledWith(["Bonus"], {
      quick: true,
    });

    expect(settledRoots.has("bonus")).toBe(true);

    expect(appState.trackExistingDownloads).toEqual(
      new Set([
        "downloads/course/1.1 intro.mp4",
        "downloads/bonus/2.1 extra.pdf",
      ]),
    );
  });

  it("initializes the set with quick mode when starting with null state", async () => {
    const loadExistingDownloadsIndex = vi.fn(
      async () => new Set(["downloads/course/1.1 intro.mp4"]),
    );

    const appState = {
      trackExistingDownloads: null as Set<string> | null,
    };

    const settledRoots = new Set<string>();

    await syncTrackExistingDownloadsForTopic({
      appState,
      folderPath: ["Course"],
      settledRoots,
      loadExistingDownloadsIndex,
    });

    expect(loadExistingDownloadsIndex).toHaveBeenCalledWith(["Course"], {
      quick: true,
    });

    expect(appState.trackExistingDownloads).toEqual(
      new Set(["downloads/course/1.1 intro.mp4"]),
    );
  });
});
