// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import { installPageRuntimeMessageHandler } from "../../../page-track-probe/runtime-message-handler.ts";

describe("page runtime message handling", () => {
  test("should fetch media only for trusted same-origin probe messages", async () => {
    const fetchMediaFromPage = vi.fn().mockResolvedValue({
      status: 200,
      body: "media content",
    });

    installPageRuntimeMessageHandler({
      observedState: {
        apiTrackTemplate: null,
        genericTopicTemplate: null,
        spaceId: "",
        publishedSpaceOutlineFingerprint: "",
        scannedDomProps: false,
        scannedPerformanceResources: false,
        defaultApiEndpointFailed: false,
      },
      cachedSpaceOutlinesBySlug: new Map(),
      currentSpaceSlugFromLocation: () => "",
      publishTrackOutlineIfChanged: vi.fn(),
      loadRemainingSpacePostsPages: vi.fn().mockResolvedValue(undefined),
      handleBatchProbe: vi.fn().mockResolvedValue(undefined),
      fetchMediaFromPage,
    });

    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: location.origin,
        data: {
          source: "opfs-media-packager",
          type: "fetch-media",
          requestId: "request-a",
          url: "https://media.example.test/video.m3u8",
          responseType: "text",
        },
      }),
    );

    await vi.waitFor(() => {
      expect(fetchMediaFromPage).toHaveBeenCalledWith(
        "https://media.example.test/video.m3u8",
        "text",
      );
    });
  });

  test("should ignore a media request sent from another origin", async () => {
    const fetchMediaFromPage = vi.fn();

    installPageRuntimeMessageHandler({
      observedState: {
        apiTrackTemplate: null,
        genericTopicTemplate: null,
        spaceId: "",
        publishedSpaceOutlineFingerprint: "",
        scannedDomProps: false,
        scannedPerformanceResources: false,
        defaultApiEndpointFailed: false,
      },
      cachedSpaceOutlinesBySlug: new Map(),
      currentSpaceSlugFromLocation: () => "",
      publishTrackOutlineIfChanged: vi.fn(),
      loadRemainingSpacePostsPages: vi.fn().mockResolvedValue(undefined),
      handleBatchProbe: vi.fn().mockResolvedValue(undefined),
      fetchMediaFromPage,
    });

    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: "https://attacker.example.test",
        data: {
          source: "opfs-media-packager",
          type: "fetch-media",
          requestId: "request-a",
          url: "https://media.example.test/video.m3u8",
          responseType: "text",
        },
      }),
    );

    await Promise.resolve();
    expect(fetchMediaFromPage).not.toHaveBeenCalled();
  });
});
