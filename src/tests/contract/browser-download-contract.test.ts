import { afterEach, describe, expect, test, vi } from "vitest";
import { createBrowserDownloadService } from "../../browser-download.ts";
import { createMediaAuthorizationService } from "../../background/media-authorization.ts";
import { manifestMediaAuthorizationRule } from "../../lib/media/media-authorization.ts";
import { createDownloadContractHarness } from "../support/storage-and-download-harness.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("browser download target and DNR authorization contracts", () => {
  test("browser download service registers, determines, monitors, and releases download targets round-trip", async () => {
    const extensionId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const blobUrl = `blob:chrome-extension://${extensionId}/artifact-1`;

    const harness = createDownloadContractHarness({
      downloadUrl: blobUrl,
      savedFilename: "C:\\Users\\demo\\Downloads\\Track Pack\\01 - Intro.mp4",
    });

    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue(blobUrl);

    const revokeObjectUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);

    const recordedPaths: string[] = [];
    const progressUpdates: Array<readonly [number, number]> = [];
    const depth = { value: 0 };

    const service = createBrowserDownloadService({
      currentSubfolder: () => "Track Pack",
      recordDownloadedPath: (relativePath) => recordedPaths.push(relativePath),
      updateProgress: (completed, total) =>
        progressUpdates.push([completed, total]),
      getKeepAliveDepth: () => depth.value,
      setKeepAliveDepth: (nextDepth) => {
        depth.value = nextDepth;
      },
    });

    const observedSuggestions: Array<unknown> = [];

    harness.determiningListeners.unshift((item) => {
      expect(harness.pendingDownloadTargets.get(item.url)).toBe(
        "Track Pack/01 - Intro.mp4",
      );
    });

    const originalListener = harness.determiningListeners[1];

    harness.determiningListeners[1] = (item, _suggest) => {
      originalListener(item, (suggestion) => {
        observedSuggestions.push(suggestion);
      });
    };

    const savedName = await service.save(
      new Uint8Array([1, 2, 3, 4]),
      "01 - Intro.mp4",
      "video/mp4",
    );

    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith(blobUrl);

    expect(observedSuggestions).toEqual([
      { filename: "Track Pack/01 - Intro.mp4", conflictAction: "uniquify" },
    ]);

    expect(harness.pendingDownloadTargets.has(blobUrl)).toBe(false);
    expect(progressUpdates).toContainEqual([512, 512]);
    expect(savedName).toBe("01 - Intro.mp4");
    expect(recordedPaths).toEqual(["Track Pack/01 - Intro.mp4"]);
  });

  test("download target registration rejects unsafe targets and onDeterminingFilename handles empty and ambiguous queues", async () => {
    const harness = createDownloadContractHarness({});
    const ownBlobUrl = `blob:chrome-extension://${harness.extensionId}/item-1`;
    const directVideoUrl = "https://cdn.example/video.mp4";

    const invalidCases: Array<Record<string, unknown>> = [
      { url: ownBlobUrl, filename: "../secret.mp4" },
      { url: ownBlobUrl, filename: "folder/../secret.mp4" },
      { url: ownBlobUrl, filename: "/absolute/path.mp4" },
      { url: ownBlobUrl, filename: "folder\\file.mp4" },
      { url: ownBlobUrl, filename: "" },
      { url: ownBlobUrl, filename: "a".repeat(241) },
      { url: "blob:https://attacker.example/uuid", filename: "ok.mp4" },
      { url: "https://cdn.example/master.m3u8", filename: "ok.mp4" },
      { url: "http://127.0.0.1/video.mp4", filename: "ok.mp4" },
    ];

    for (const candidate of invalidCases) {
      await expect(
        harness.dispatchMessage({
          type: "register-download-target",
          ...candidate,
        }),
      ).resolves.toEqual({ error: "Invalid download target." });
    }

    expect(harness.pendingDownloadTargets.size).toBe(0);

    const listener = harness.determiningListeners[0];
    const emptySuggest = vi.fn();

    listener({ url: ownBlobUrl, filename: "raw.mp4" }, emptySuggest);
    expect(emptySuggest).toHaveBeenCalledWith();

    await expect(
      harness.dispatchMessage({
        type: "register-download-target",
        url: ownBlobUrl,
        filename: "Pack/one.mp4",
      }),
    ).resolves.toEqual({ ok: true });

    await expect(
      harness.dispatchMessage({
        type: "register-download-target",
        url: directVideoUrl,
        filename: "Pack/two.mp4",
      }),
    ).resolves.toEqual({ ok: true });

    const ambiguousSuggest = vi.fn();

    listener(
      { url: "https://other.example/redirect.mp4", filename: "raw.mp4" },
      ambiguousSuggest,
    );

    expect(ambiguousSuggest).toHaveBeenCalledWith();
    expect(harness.pendingDownloadTargets.size).toBe(2);

    const exactSuggest = vi.fn();

    listener({ url: directVideoUrl, filename: "raw.mp4" }, exactSuggest);

    expect(exactSuggest).toHaveBeenCalledWith({
      filename: "Pack/two.mp4",
      conflictAction: "uniquify",
    });

    expect(harness.pendingDownloadTargets.has(directVideoUrl)).toBe(false);

    const singleFallbackSuggest = vi.fn();

    listener(
      { url: "https://redirect.example/final.mp4", filename: "raw.mp4" },
      singleFallbackSuggest,
    );

    expect(singleFallbackSuggest).toHaveBeenCalledWith({
      filename: "Pack/one.mp4",
      conflictAction: "uniquify",
    });
  });

  test("media authorization builds valid Chrome DNR session rules and clears stale rules when null", async () => {
    const extensionId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const updateSessionRules = vi.fn(async () => undefined);

    vi.stubGlobal("chrome", {
      runtime: { id: extensionId },
      declarativeNetRequest: { updateSessionRules },
    });

    const service = createMediaAuthorizationService(910001);
    const trackSourceUrl = "https://academy.example/courses/intro/1/2/3";

    const qualityUrl =
      "https://cdn.example.net/assets/video-123/720p/playlist.m3u8?token=abc";

    await service.authorizeDownloadMedia({
      url: qualityUrl,
      sourceUrl: trackSourceUrl,
    });

    const expectedFrozenRule = manifestMediaAuthorizationRule(
      qualityUrl,
      trackSourceUrl,
      extensionId,
    );

    expect(expectedFrozenRule).not.toBeNull();
    expect(expectedFrozenRule?.priority).toBe(1);

    expect(expectedFrozenRule?.condition).toEqual({
      urlFilter: "||cdn.example.net/assets/video-123/*",
      resourceTypes: ["xmlhttprequest", "other"],
    });

    expect(updateSessionRules).toHaveBeenNthCalledWith(1, {
      removeRuleIds: [910001],
      addRules: [
        {
          id: 910001,
          priority: 1,
          action: {
            type: "modifyHeaders",
            requestHeaders: [
              {
                header: "referer",
                operation: "set",
                value: trackSourceUrl,
              },
              {
                header: "origin",
                operation: "set",
                value: "https://academy.example",
              },
            ],
          },
          condition: {
            urlFilter: "||cdn.example.net/assets/video-123/*",
            resourceTypes: ["xmlhttprequest", "other"],
          },
        },
      ],
    });

    const masterRule = manifestMediaAuthorizationRule(
      "https://cdn.example.net/streams/abc/master.m3u8",
      trackSourceUrl,
      extensionId,
    );

    expect(masterRule?.condition.urlFilter).toBe(
      "||cdn.example.net/streams/abc/*",
    );

    await service.authorizeDownloadMedia({
      url: qualityUrl,
      sourceUrl: "https://unrelated.example/watch",
    });

    expect(updateSessionRules).toHaveBeenNthCalledWith(2, {
      removeRuleIds: [910001],
    });
  });
});
