import { describe, expect, it, vi } from "vitest";
import { createDownloadRequestHandlers } from "../../background/download-request-message-handlers.ts";

describe("background download messages", () => {
  it("validates registered targets and releases them", () => {
    const pendingDownloadTargets = new Map<string, string>();

    const handlers = createDownloadRequestHandlers({
      isAllowedDownloadTargetUrl: (url): url is string =>
        typeof url === "string" && url.startsWith("blob:"),
      isSafeDownloadTarget: (name): name is string =>
        typeof name === "string" && !name.includes(".."),
      pendingDownloadTargets,
      extensionOrigin: "chrome-extension://example",
      authorizeDownloadMedia: vi.fn(async () => {}),
      validTabId: (value): value is number => typeof value === "number",
      fetchFromTrackPage: vi.fn(async () => ({ status: 200, body: "data" })),
      errorMessage: (error) => String(error),
      handlePageMediaResult: vi.fn(),
    });

    const respond = vi.fn();

    expect(
      handlers["register-download-target"](
        { url: "blob:video", filename: "Video.mp4" },
        {},
        respond,
      ),
    ).toBe(false);

    expect(pendingDownloadTargets.get("blob:video")).toBe("Video.mp4");
    handlers["release-download-target"]({ url: "blob:video" }, {}, respond);
    expect(pendingDownloadTargets.size).toBe(0);

    handlers["register-download-target"](
      { url: "blob:video", filename: "../unsafe" },
      {},
      respond,
    );

    expect(respond).toHaveBeenLastCalledWith({
      error: "Invalid download target.",
    });
  });

  it("fetches media through the source tab and rejects unsafe requests", async () => {
    const fetchFromTrackPage = vi.fn(async () => ({
      status: 200,
      body: "data",
    }));

    const handlers = createDownloadRequestHandlers({
      isAllowedDownloadTargetUrl: (_url): _url is string => false,
      isSafeDownloadTarget: (value): value is string =>
        typeof value === "string",
      pendingDownloadTargets: new Map(),
      extensionOrigin: "chrome-extension://example",
      authorizeDownloadMedia: vi.fn(async () => {}),
      validTabId: (value): value is number => typeof value === "number",
      fetchFromTrackPage,
      errorMessage: (error) => String(error),
      handlePageMediaResult: vi.fn(),
    });

    const respond = vi.fn();

    expect(
      handlers["fetch-source-media"](
        { sourceTabId: 7, url: "javascript:alert(1)", responseType: "bytes" },
        {},
        respond,
      ),
    ).toBe(false);

    expect(respond).toHaveBeenLastCalledWith({
      error: "Invalid page media request.",
      handled: true,
    });

    expect(
      handlers["fetch-source-media"](
        {
          sourceTabId: 7,
          url: "https://media.example/video.mp4",
          responseType: "bytes",
        },
        {},
        respond,
      ),
    ).toBe(true);

    await vi.waitFor(() =>
      expect(respond).toHaveBeenLastCalledWith({
        status: 200,
        body: "data",
        handled: true,
      }),
    );

    expect(fetchFromTrackPage).toHaveBeenCalledWith(
      7,
      "https://media.example/video.mp4",
      "bytes",
    );
  });
});
