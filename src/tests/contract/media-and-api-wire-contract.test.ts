// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { parseHlsMaster } from "../../lib/media/hls-master.ts";
import { validatedDownloadRequest } from "../../lib/security/extension-messages.ts";
import { createManifestAnalysisService } from "../../app/manifest-analysis.ts";
import { createApiTrackDecoder } from "../../page-track-probe/api-track-decoder.ts";
import { createPageTrackMessages } from "../../page-track-probe/page-track-messages.ts";
import { createTrackProbeMessageHandlers } from "../../background/track-probe-message-handlers.ts";
import { createDocumentExportService } from "../../app/document-export.ts";
import {
  assertValidPdfXrefTable,
  buildFakeJpegBytes,
  bytesToDataUrl,
  deflateJsonEnvelope,
  installMessageListenerTracker,
  installTrackedWindowBridge,
  installWebCompressionStreams,
  setHappyDomUrl,
  setupSlidesExportWireHarness,
  stubPostMessageBridge,
} from "../support/wire-contract-harness.ts";

const listenerCleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of listenerCleanups.splice(0)) {
    cleanup();
  }

  setHappyDomUrl("about:blank");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("media, API, and PDF binary wire contracts", () => {
  test("HLS master parser output passes request validation and populates manifest analysis UI options", async () => {
    const masterUrl = "https://cdn.example.net/media/master.m3u8";

    const manifestText = [
      "#EXTM3U",
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-main",NAME="Fallback",URI="audio/fallback.m3u8"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-main",NAME="Auto",AUTOSELECT=YES,URI="audio/auto.m3u8"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio-main",NAME="Primary",DEFAULT=YES,AUTOSELECT=YES,URI="audio/default.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=854x480,CODECS="avc1.4d401f"',
      "v/480p/index.m3u8",
      '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,AUDIO="audio-main",CODECS="avc1.640028,mp4a.40.2"',
      "v/1080p/index.m3u8",
      '#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720,AUDIO="audio-main",CODECS="avc1.4d401f,mp4a.40.2"',
      "v/720p/index.m3u8",
    ].join("\n");

    const parsedMaster = parseHlsMaster(manifestText, masterUrl);

    expect(parsedMaster.isMaster).toBe(true);

    expect(parsedMaster.qualityOptions).toEqual([
      {
        url: "https://cdn.example.net/media/v/1080p/index.m3u8",
        label: "1080p (1920×1080)",
        audioUri: "https://cdn.example.net/media/audio/default.m3u8",
      },
      {
        url: "https://cdn.example.net/media/v/720p/index.m3u8",
        label: "720p (1280×720)",
        audioUri: "https://cdn.example.net/media/audio/default.m3u8",
      },
      {
        url: "https://cdn.example.net/media/v/480p/index.m3u8",
        label: "480p (854×480)",
      },
    ]);

    const validated = validatedDownloadRequest({
      url: masterUrl,
      selectedQualityUrl: parsedMaster.qualityOptions[1].url,
      selectedLabel: parsedMaster.qualityOptions[1].label,
      qualityOptions: parsedMaster.qualityOptions,
      title: "HLS Wire Check",
    });

    expect(validated).not.toBeNull();
    expect(validated?.qualityOptions).toEqual(parsedMaster.qualityOptions);

    const manifestInput = document.createElement("input");
    const qualitySelect = document.createElement("select");

    manifestInput.value = masterUrl;

    const appState = {
      manifestAnalysis: null,
      controller: null,
      selectedQualityManifestUrl: validated?.selectedQualityUrl ?? null,
    };

    const manifestAnalysis = createManifestAnalysisService({
      appState,
      manifestUrl: manifestInput,
      qualitySelect,
      fetchText: async () => manifestText,
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    const supplied = manifestAnalysis.suppliedQualityChoices(
      validated?.qualityOptions ?? [],
    );

    manifestAnalysis.applyQualityChoices(supplied);

    const expectedLabels = [
      "1080p (1920×1080)",
      "720p (1280×720)",
      "480p (854×480)",
    ];

    expect(
      [...qualitySelect.options].map((option) => option.textContent),
    ).toEqual(expectedLabels);

    expect(qualitySelect.value).toBe("1");

    await manifestAnalysis.analyze();

    expect(
      [...qualitySelect.options].map((option) => option.textContent),
    ).toEqual(expectedLabels);

    expect(qualitySelect.value).toBe("1");

    const bandwidthOnly = parseHlsMaster(
      "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1500000\nlow/stream.m3u8",
      masterUrl,
    );

    expect(bandwidthOnly.qualityOptions[0]?.label).toBe("1500 kbps");

    const rejectedBandwidthOnly = validatedDownloadRequest({
      url: masterUrl,
      selectedQualityUrl: bandwidthOnly.qualityOptions[0].url,
      qualityOptions: bandwidthOnly.qualityOptions,
    });

    expect(rejectedBandwidthOnly?.qualityOptions).toEqual([]);
  });

  test("API track decoder payloads cross window bridge into background stream recorder intact", async () => {
    installWebCompressionStreams();
    const extensionId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const trackPageUrl = "https://academy.example/courses/demo/1/2/3";

    setHappyDomUrl(trackPageUrl);
    listenerCleanups.push(installMessageListenerTracker());
    stubPostMessageBridge();

    const recordTrackStream = vi.fn(async () => undefined);

    vi.stubGlobal("chrome", {
      runtime: { id: extensionId },
      tabs: {
        get: vi.fn(async (tabId: number) => ({ id: tabId, url: trackPageUrl })),
      },
    });

    const backgroundHandlers = createTrackProbeMessageHandlers({
      hiddenFrameProbes: new Map(),
      hiddenFrameKey: (tabId, frameId) => `${tabId}:${frameId}`,
      recordTrackStream,
      recordPageDirectVideo: vi.fn(async () => undefined),
      resolveActiveHeadlessProbe: () => null,
    });

    const backgroundResponses: Array<{ readonly ok?: boolean }> = [];

    installTrackedWindowBridge((message) => {
      const handler = backgroundHandlers[String(message.type)];

      if (!handler) {
        return;
      }

      handler(
        message,
        {
          id: extensionId,
          frameId: 0,
          url: trackPageUrl,
          tab: { id: 7, url: trackPageUrl } as chrome.tabs.Tab,
        } as chrome.runtime.MessageSender,
        (response) =>
          backgroundResponses.push(response as { readonly ok?: boolean }),
      );
    });

    const decoder = createApiTrackDecoder(new Map());
    const pageMessages = createPageTrackMessages();

    const embeddedEnvelope = await deflateJsonEnvelope({
      tipo: 7,
      url: "https://player.vimeo.com/video/987654321",
    });

    const directEnvelope = await deflateJsonEnvelope({
      tipo: 12,
      url: "https://cdn.example.net/topic-2/master.m3u8",
      subtitles: [
        {
          url: "https://cdn.example.net/topic-2/en.vtt",
          language: "en",
          label: "English",
        },
      ],
    });

    const decodedEmbed = await decoder.decodeApiTrackEnvelope(
      embeddedEnvelope,
      "topic-1",
    );

    const decodedDirect = await decoder.decodeApiTrackEnvelope(
      directEnvelope,
      "topic-2",
    );

    expect(decodedEmbed.validEnvelope).toBe(true);
    expect(decodedDirect.validEnvelope).toBe(true);

    pageMessages.emitCurrentTrackStream(decodedEmbed.stream!);
    pageMessages.emitCurrentTrackStream(decodedDirect.stream!);

    await vi.waitFor(() => {
      expect(recordTrackStream).toHaveBeenCalledTimes(2);
    });

    expect(recordTrackStream).toHaveBeenNthCalledWith(
      1,
      7,
      { url: "https://player.vimeo.com/video/987654321", mediaUrl: "" },
      0,
    );

    expect(recordTrackStream).toHaveBeenNthCalledWith(
      2,
      7,
      {
        url: "https://cdn.example.net/topic-2/master.m3u8",
        mediaUrl: "https://cdn.example.net/topic-2/master.m3u8",
      },
      0,
    );

    expect(backgroundResponses).toEqual([{ ok: true }, { ok: true }]);
  });

  test("API track decoder error and no-video payloads never emit across the bridge", async () => {
    installWebCompressionStreams();
    setHappyDomUrl("https://academy.example/courses/demo/1/2/3");
    listenerCleanups.push(installMessageListenerTracker());

    const postMessageSpy = vi.spyOn(window, "postMessage");
    const sendMessage = vi.fn();

    installTrackedWindowBridge(sendMessage);

    const decoder = createApiTrackDecoder(new Map());
    const pageMessages = createPageTrackMessages();
    const primitiveEnvelope = await deflateJsonEnvelope("just-a-string");

    for (const badInput of [
      "not-json",
      JSON.stringify({}),
      JSON.stringify({ content: "!!!not-base64!!!" }),
      JSON.stringify({ content: btoa("corrupt-deflate-bytes") }),
      primitiveEnvelope,
    ]) {
      await expect(decoder.decodeApiTrackEnvelope(badInput)).resolves.toEqual({
        validEnvelope: false,
        stream: null,
      });
    }

    const noVideoEnvelope = await deflateJsonEnvelope({
      tipo: 99,
      nome: "Reading topic only",
    });

    await expect(
      decoder.decodeApiTrackEnvelope(noVideoEnvelope),
    ).resolves.toEqual({
      validEnvelope: true,
      stream: null,
    });

    pageMessages.emitCurrentTrackStream({ url: "", mediaUrl: "" });
    expect(postMessageSpy).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  test("slides export builds a valid PDF-1.4 document with proportional MediaBox and exact xref offsets", async () => {
    const jpegOne = buildFakeJpegBytes(0xc0, 1920, 1080);
    const jpegTwo = buildFakeJpegBytes(0xc2, 800, 600);

    setupSlidesExportWireHarness({
      ok: true,
      frames: [bytesToDataUrl(jpegOne), bytesToDataUrl(jpegTwo)],
    });

    const exporter = createDocumentExportService({
      currentDownloadSubfolder: () => "Pack",
      existingDownloads: () => null,
      isAlreadyDownloadedFile: () => false,
    });

    const exported = await exporter.exportLinkPayload(
      {
        kind: "slides",
        title: "Architecture Slides",
        url: "https://slides.example.test/deck?slide=2",
      },
      new AbortController().signal,
    );

    expect(exported.extension).toBe("pdf");
    expect(exported.mime).toBe("application/pdf");

    const pdfBytes = exported.contents as Uint8Array;
    const pdfText = new TextDecoder("latin1").decode(pdfBytes);

    expect([...pdfBytes.subarray(0, 15)]).toEqual([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3,
      0xcf, 0xd3, 0x0a,
    ]);

    expect(pdfText.endsWith("%%EOF\n")).toBe(true);
    expect(pdfText).toContain("/MediaBox [0 0 960 540]");
    expect(pdfText).toContain("/MediaBox [0 0 960 720]");
    expect(pdfText).toContain("/Width 1920 /Height 1080");
    expect(pdfText).toContain("/Width 800 /Height 600");

    assertValidPdfXrefTable(pdfBytes, pdfText, 8);
  });

  test("slides export rejects empty, non-data-URL, and failed captures cleanly", async () => {
    const exporter = createDocumentExportService({
      currentDownloadSubfolder: () => "Pack",
      existingDownloads: () => null,
      isAlreadyDownloadedFile: () => false,
    });

    const slideLink = {
      kind: "slides" as const,
      title: "Deck",
      url: "https://slides.example.test/deck",
    };

    setupSlidesExportWireHarness({ ok: true, frames: [] });

    await expect(
      exporter.exportLinkPayload(slideLink, new AbortController().signal),
    ).rejects.toThrow("Headless slide capture produced no frames.");

    vi.restoreAllMocks();

    setupSlidesExportWireHarness({
      ok: true,
      frames: ["https://cdn.example/frame.jpg", "not-a-data-url"],
    });

    await expect(
      exporter.exportLinkPayload(slideLink, new AbortController().signal),
    ).rejects.toThrow("Headless slide capture produced no frames.");

    vi.restoreAllMocks();

    setupSlidesExportWireHarness({
      ok: false,
      error: "Slides deck requires sign-in.",
    });

    await expect(
      exporter.exportLinkPayload(slideLink, new AbortController().signal),
    ).rejects.toThrow("Slides deck requires sign-in.");
  });
});
