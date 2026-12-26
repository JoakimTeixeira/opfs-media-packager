// @vitest-environment happy-dom
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  DEFAULT_DOWNLOAD_PREFERENCES,
  OUTPUT_FORMAT_OPTIONS,
  renderPreferenceOptions,
  SEGMENT_CONCURRENCY_OPTIONS,
  segmentConcurrencyOrDefault,
  subtitleDownloadPreferenceOrDefault,
  TRACK_DOWNLOAD_MODE_OPTIONS,
  trackDownloadModeOrDefault,
  trackQualityPreferenceFromLabel,
  trackQualityPreferenceOrDefault,
  outputFormatOrDefault,
} from "../../lib/downloads/download-preferences.ts";
import { mergeTrackDownloadPreferences } from "../../background/track-download-preference-update.ts";
import { validatedDownloadRequest } from "../../lib/security/extension-messages.ts";
import { parseHlsMaster } from "../../lib/media/hls-master.ts";
import { createTrackDownloadMessageHandlers } from "../../background/track-download-message-handlers.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function loadSanitizedTrackHtmlDocument(): Promise<Document> {
  const rawHtml = await readFile(
    resolve(process.cwd(), "src", "track.html"),
    "utf8",
  );

  const sanitizedHtml = rawHtml.replace(/<link\b[^>]*>/gi, "");

  return new DOMParser().parseFromString(sanitizedHtml, "text/html");
}

describe("download preferences HTML, domain, background, and validation contracts", () => {
  test("track.html selects and download-preferences options agree across normalizers, mergeTrackDownloadPreferences, and validatedDownloadRequest", async () => {
    const doc = await loadSanitizedTrackHtmlDocument();

    const qualityValues = [
      ...(doc.querySelector("#track-quality") as HTMLSelectElement).options,
    ].map((option) => option.value);

    const subtitleValues = [
      ...(doc.querySelector("#subtitle-mode") as HTMLSelectElement).options,
    ].map((option) => option.value);

    expect(qualityValues.length).toBeGreaterThanOrEqual(5);
    expect(subtitleValues).toEqual(["include", "none"]);

    for (const qualityValue of qualityValues) {
      expect(trackQualityPreferenceOrDefault(qualityValue)).toBe(qualityValue);

      const merged = mergeTrackDownloadPreferences(
        { ...DEFAULT_DOWNLOAD_PREFERENCES },
        { trackQualityPreference: qualityValue },
      );

      expect(merged.trackQualityPreference).toBe(qualityValue);
    }

    for (const subtitleValue of subtitleValues) {
      expect(subtitleDownloadPreferenceOrDefault(subtitleValue)).toBe(
        subtitleValue,
      );
    }

    vi.stubGlobal(
      "Option",
      function OptionConstructor(
        text: string,
        value: string,
      ): HTMLOptionElement {
        const option = document.createElement("option");

        option.textContent = text;
        option.value = value;

        return option;
      },
    );

    const formatSelect = document.createElement("select");
    const modeSelect = document.createElement("select");
    const concurrencySelect = document.createElement("select");

    vi.stubGlobal("Option", function FakeOption(text = "", value = "") {
      const option = document.createElement("option");

      option.text = text;
      option.value = value;

      return option;
    });

    renderPreferenceOptions(formatSelect, OUTPUT_FORMAT_OPTIONS);
    renderPreferenceOptions(modeSelect, TRACK_DOWNLOAD_MODE_OPTIONS);
    renderPreferenceOptions(concurrencySelect, SEGMENT_CONCURRENCY_OPTIONS);

    expect([...formatSelect.options].map((option) => option.value)).toEqual(
      OUTPUT_FORMAT_OPTIONS.map((option) => option.value),
    );

    expect([...modeSelect.options].map((option) => option.value)).toEqual(
      TRACK_DOWNLOAD_MODE_OPTIONS.map((option) => option.value),
    );

    expect(
      [...concurrencySelect.options].map((option) => option.value),
    ).toEqual(SEGMENT_CONCURRENCY_OPTIONS.map((option) => option.value));

    for (const { value } of OUTPUT_FORMAT_OPTIONS) {
      expect(outputFormatOrDefault(value)).toBe(value);

      const validated = validatedDownloadRequest({
        url: "https://cdn.example.net/master.m3u8",
        selectedQualityUrl: "https://cdn.example.net/720p/index.m3u8",
        outputFormat: value,
      });

      expect(validated?.outputFormat).toBe(value);

      expect(
        mergeTrackDownloadPreferences(
          { ...DEFAULT_DOWNLOAD_PREFERENCES },
          { outputFormat: value },
        ).outputFormat,
      ).toBe(value);
    }

    for (const { value } of TRACK_DOWNLOAD_MODE_OPTIONS) {
      expect(trackDownloadModeOrDefault(value)).toBe(value);

      const validated = validatedDownloadRequest({
        url: "https://cdn.example.net/master.m3u8",
        selectedQualityUrl: "https://cdn.example.net/720p/index.m3u8",
        downloadMode: value,
      });

      expect(validated?.downloadMode).toBe(value);
    }

    for (const { value } of SEGMENT_CONCURRENCY_OPTIONS) {
      const numericValue = Number(value);

      expect(segmentConcurrencyOrDefault(numericValue)).toBe(numericValue);

      const validated = validatedDownloadRequest({
        url: "https://cdn.example.net/master.m3u8",
        selectedQualityUrl: "https://cdn.example.net/720p/index.m3u8",
        segmentConcurrency: numericValue,
      });

      expect(validated?.segmentConcurrency).toBe(numericValue);
    }

    const bounded = mergeTrackDownloadPreferences(
      { ...DEFAULT_DOWNLOAD_PREFERENCES, trackQualityPreference: "720" },
      {
        trackQualityPreference: "invalid-tier",
        segmentConcurrency: 99,
        preferredQualityLabel: "x".repeat(140),
      },
    );

    expect(bounded.trackQualityPreference).toBe("720");
    expect(bounded.segmentConcurrency).toBe(10);
    expect(String(bounded.preferredQualityLabel)).toHaveLength(100);
  });

  test("parsed HLS quality labels extract numeric height preferences for update-track-download-preferences", async () => {
    const master = parseHlsMaster(
      [
        "#EXTM3U",
        "#EXT-X-STREAM-INF:BANDWIDTH=4200000,RESOLUTION=1920x1080",
        "1080p/index.m3u8",
        "#EXT-X-STREAM-INF:BANDWIDTH=2100000,RESOLUTION=1280x720",
        "720p/index.m3u8",
        "#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=854x480",
        "480p/index.m3u8",
      ].join("\n"),
      "https://cdn.example.net/master.m3u8",
    );

    const extractedHeights = master.qualityOptions.map((option) =>
      trackQualityPreferenceFromLabel(option.label),
    );

    expect(extractedHeights).toEqual(["1080", "720", "480"]);
    expect(trackQualityPreferenceFromLabel("1500 kbps")).toBe("");

    for (const height of extractedHeights) {
      expect(trackQualityPreferenceOrDefault(height)).toBe(height);
    }

    const sessionData = new Map<string, Record<string, unknown>>([
      [
        "track-download:plan-1",
        {
          title: "Track Plan",
          outputFormat: "mp4",
          segmentConcurrency: 3,
          trackQualityPreference: "best",
        },
      ],
    ]);

    vi.stubGlobal("chrome", {
      storage: {
        session: {
          get: vi.fn(async (key: string) => ({ [key]: sessionData.get(key) })),
          set: vi.fn(async (items: Record<string, Record<string, unknown>>) => {
            for (const [entryKey, entryValue] of Object.entries(items)) {
              sessionData.set(entryKey, entryValue);
            }
          }),
        },
      },
    });

    const handlers = createTrackDownloadMessageHandlers({
      handleOpenTrackDownload: () => false,
      handleAsyncExport: () => false,
      exportExcalidrawSvg: async () => ({ ok: false }),
      exportSlidesToPdf: async () => ({ ok: false }),
      mergeTrackDownloadPreferences,
    });

    const chosenOption = master.qualityOptions[1];
    const chosenHeight = trackQualityPreferenceFromLabel(chosenOption.label);
    const sendResponse = vi.fn();

    handlers["update-track-download-preferences"](
      {
        trackDownloadId: "plan-1",
        trackQualityPreference: chosenHeight,
        preferredQualityLabel: chosenOption.label,
        outputFormat: "mkv",
        segmentConcurrency: 5,
      },
      {},
      sendResponse,
    );

    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({ ok: true });
    });

    expect(sessionData.get("track-download:plan-1")).toMatchObject({
      trackQualityPreference: "720",
      preferredQualityLabel: "720p (1280×720)",
      outputFormat: "mkv",
      segmentConcurrency: 5,
    });
  });
});
