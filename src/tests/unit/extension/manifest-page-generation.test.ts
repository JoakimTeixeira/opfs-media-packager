import { afterEach, describe, expect, test, vi } from "vitest";
import { captureManifestPageGeneration } from "../../../background/manifest-recording-stages.ts";
import type { TabDetectionState } from "../../../background/types.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("manifest page generation", () => {
  test("captures the generation after synchronizing the newly navigated page", async () => {
    const pageUrl = "https://training.example.test/c/second";
    const generation = { value: 0 };

    vi.stubGlobal("chrome", {
      tabs: { get: vi.fn(async () => ({ url: pageUrl })) },
    });

    const synchronizePageState = vi.fn(async (): Promise<TabDetectionState> => {
      generation.value += 1;

      return { pageUrl, streams: [], subtitles: [] };
    });

    const result = await captureManifestPageGeneration(7, pageUrl, {
      enqueueDetection: (task) => task(),
      synchronizePageState,
      currentTabGeneration: () => generation.value,
    });

    expect(result).toBe(1);
    expect(synchronizePageState).toHaveBeenCalledWith(7, pageUrl);
  });

  test("rejects a manifest when the tab has already navigated elsewhere", async () => {
    vi.stubGlobal("chrome", {
      tabs: {
        get: vi.fn(async () => ({
          url: "https://training.example.test/c/third",
        })),
      },
    });

    const synchronizePageState = vi.fn(
      async (): Promise<TabDetectionState> => ({
        pageUrl: "",
        streams: [],
        subtitles: [],
      }),
    );

    const result = await captureManifestPageGeneration(
      7,
      "https://training.example.test/c/second",
      {
        enqueueDetection: (task) => task(),
        synchronizePageState,
        currentTabGeneration: () => 0,
      },
    );

    expect(result).toBeNull();
    expect(synchronizePageState).not.toHaveBeenCalled();
  });
});
