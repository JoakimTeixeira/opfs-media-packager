// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createManifestAnalysisService } from "../../../app/manifest-analysis.ts";
import type { MasterManifestAnalysis } from "../../../hls-parser.ts";

function createService() {
  const appState = {
    manifestAnalysis: null as MasterManifestAnalysis | null,
    controller: null as AbortController | null,
    selectedQualityManifestUrl: null as string | null,
  };

  const manifestUrl = document.createElement("input");
  const qualitySelect = document.createElement("select");

  const fetchText = vi.fn(
    async () =>
      "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\n720p/index.m3u8\n",
  );

  const setBusy = vi.fn();
  const setStatus = vi.fn();

  const service = createManifestAnalysisService({
    appState,
    manifestUrl,
    qualitySelect,
    fetchText,
    setBusy,
    setStatus,
  });

  return {
    appState,
    manifestUrl,
    qualitySelect,
    fetchText,
    setBusy,
    setStatus,
    service,
  };
}

describe("manifest analysis", () => {
  it("renders master qualities and retains a selected rendition", async () => {
    const services = createService();

    services.manifestUrl.value = "https://media.example/master.m3u8";
    await services.service.analyze();
    expect(services.qualitySelect.options).toHaveLength(1);

    expect(services.qualitySelect.options[0].textContent).toBe(
      "720p (1280×720)",
    );

    expect(services.appState.controller).toBeNull();
    expect(services.setBusy).toHaveBeenLastCalledWith(false);

    services.appState.selectedQualityManifestUrl =
      "https://media.example/1080.m3u8";

    services.service.applyQualityChoices(
      services.service.suppliedQualityChoices([
        { label: "720p", url: "https://media.example/720.m3u8" },
        { label: "1080p", url: "https://media.example/1080.m3u8" },
      ]),
    );

    expect(services.qualitySelect.value).toBe("1");
  });

  it("recognizes a media playlist in a quality directory", async () => {
    const services = createService();

    services.manifestUrl.value = "https://media.example/720p/index.m3u8";

    services.fetchText.mockResolvedValue(
      "#EXTM3U\n#EXTINF:4,\nsegment.ts\n#EXT-X-ENDLIST",
    );

    await services.service.analyze();

    expect(services.appState.manifestAnalysis?.qualityOptions[0].label).toBe(
      "720p",
    );
  });

  it("rejects unsafe URLs and resets busy state when fetching fails", async () => {
    const services = createService();

    await expect(services.service.analyze()).rejects.toThrow(
      "Paste an M3U8 URL",
    );

    services.manifestUrl.value = "http://127.0.0.1/private.m3u8";
    await expect(services.service.analyze()).rejects.toThrow("remote HTTP");
    services.manifestUrl.value = "https://media.example/index.m3u8";
    services.fetchText.mockRejectedValue(new Error("Network failed"));
    await expect(services.service.analyze()).rejects.toThrow("Network failed");
    expect(services.appState.controller).toBeNull();
    expect(services.setBusy).toHaveBeenLastCalledWith(false);
  });
});
