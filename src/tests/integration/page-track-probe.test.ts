// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";

test("main-world probe installs once and responds to authorized media requests", async () => {
  const originalFetch = globalThis.fetch;
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  const originalHeader = XMLHttpRequest.prototype.setRequestHeader;
  const originalPush = history.pushState;
  const originalReplace = history.replaceState;
  const addListener = vi.spyOn(window, "addEventListener");

  const postMessage = vi
    .spyOn(window, "postMessage")
    .mockImplementation(() => {});

  const fetchMedia = vi.fn(async () => new Response("WEBVTT", { status: 200 }));

  vi.stubGlobal("fetch", fetchMedia);

  try {
    await import("../../page-track-probe.ts");

    expect(
      (window as unknown as { __opfsMediaPackagerProbeLoaded: boolean })
        .__opfsMediaPackagerProbeLoaded,
    ).toBe(true);

    window.dispatchEvent(
      new MessageEvent("message", {
        origin: location.origin,
        source: window,
        data: {
          source: "opfs-media-packager",
          type: "fetch-media",
          requestId: "request",
          url: "https://media.example/subtitles.vtt",
          responseType: "text",
        },
      }),
    );

    await vi.waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "fetch-media-result",
          requestId: "request",
          response: { status: 200, body: "WEBVTT" },
        }),
        location.origin,
      ),
    );

    expect(fetchMedia).toHaveBeenCalledWith(
      "https://media.example/subtitles.vtt",
      expect.objectContaining({ credentials: "omit" }),
    );
  } finally {
    for (const [type, listener] of addListener.mock.calls) {
      if (listener) {
        window.removeEventListener(type, listener);
      }
    }

    XMLHttpRequest.prototype.open = originalOpen;
    XMLHttpRequest.prototype.send = originalSend;
    XMLHttpRequest.prototype.setRequestHeader = originalHeader;
    history.pushState = originalPush;
    history.replaceState = originalReplace;
    Reflect.deleteProperty(window, "__opfsMediaPackagerProbeLoaded");
    vi.unstubAllGlobals();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  }
});
