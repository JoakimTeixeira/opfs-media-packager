import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyTopicCompanionDocuments } from "../../lib/materials/topic-assets.ts";
import { validatedDownloadRequest } from "../../lib/security/extension-messages.ts";
import type { TrackScan } from "../../background/types.ts";
import { createHandoffBackendHarness } from "../support/download-handoff-harness.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("download handoff backend session contract", () => {
  it("enforces open-track-download precondition errors for empty lists, empty selections, and mode mismatches", async () => {
    const backend = createHandoffBackendHarness();

    const missingScanResponse = await backend.sendRuntimeMessage({
      type: "open-track-download",
      scanId: "missing-scan",
    });

    expect(missingScanResponse).toEqual({
      error: "No stream topics are ready to download.",
    });

    const docsOnlyScan: TrackScan = {
      id: "docs-only-scan",
      title: "Docs Only",
      status: "ready",
      nextTopicIndex: 1,
      currentTopicIndex: null,
      startedAt: 1_700_000_000_000,
      topics: [
        {
          id: "topic-0",
          url: "https://training.example/courses/docs/0",
          fileTitle: "01. Reading",
          folderPath: [],
        },
      ],
      discovered: [
        {
          topicIndex: 0,
          key: "docs-0",
          title: "01. Reading",
          url: "",
          host: "training.example",
          sourceUrl: "https://training.example/courses/docs/0",
          kind: "direct",
          detectedAt: 1_700_000_000_100,
          folderPath: [],
          qualityOptions: [],
          subtitles: [],
          documents: {
            ...emptyTopicCompanionDocuments(),
            markdown: "# Notes",
          },
        },
      ],
    };

    await backend.trackScanStore.setTrackScan(docsOnlyScan);

    const emptySelectionResponse = await backend.sendRuntimeMessage({
      type: "open-track-download",
      scanId: "docs-only-scan",
      selectedTopicIndices: [],
      trackDownloadMode: "all",
    });

    expect(emptySelectionResponse).toEqual({
      error: "Select at least one topic to download.",
    });

    const modeMismatchResponse = await backend.sendRuntimeMessage({
      type: "open-track-download",
      scanId: "docs-only-scan",
      selectedTopicIndices: [0],
      trackDownloadMode: "videos",
    });

    expect(modeMismatchResponse).toEqual({
      error: "No downloadable topic documents or streams were found.",
    });

    expect(backend.tabsCreate).not.toHaveBeenCalled();
  });

  it("records completed topic indices idempotently and rejects non-integer indices without mutating state", async () => {
    const backend = createHandoffBackendHarness();
    const key = "track-download:session-1";

    await backend.sessionStorage.set({
      [key]: {
        title: "Track",
        topics: [],
        completedTopicIndices: [1],
      },
    });

    const nonIntegerInputs: readonly unknown[] = [1.5, Number.NaN, "2", null];

    for (const badIndex of nonIntegerInputs) {
      const response = await backend.sendRuntimeMessage({
        type: "complete-track-download-topic",
        trackDownloadId: "session-1",
        topicIndex: badIndex,
      });

      expect(response).toEqual({ ok: false });
    }

    expect(
      (
        backend.sessionStorage.data.get(key) as {
          completedTopicIndices: number[];
        }
      ).completedTopicIndices,
    ).toEqual([1]);

    const duplicateResponse = await backend.sendRuntimeMessage({
      type: "complete-track-download-topic",
      trackDownloadId: "session-1",
      topicIndex: 1,
    });

    expect(duplicateResponse).toEqual({ ok: true });

    expect(
      (
        backend.sessionStorage.data.get(key) as {
          completedTopicIndices: number[];
        }
      ).completedTopicIndices,
    ).toEqual([1]);

    const appendResponse = await backend.sendRuntimeMessage({
      type: "complete-track-download-topic",
      trackDownloadId: "session-1",
      topicIndex: 3,
    });

    expect(appendResponse).toEqual({ ok: true });

    expect(
      (
        backend.sessionStorage.data.get(key) as {
          completedTopicIndices: number[];
        }
      ).completedTopicIndices,
    ).toEqual([1, 3]);
  });

  it("enforces update-track-download-preferences schema boundaries, clamping, and label bounds", async () => {
    const backend = createHandoffBackendHarness();
    const key = "track-download:prefs-1";

    await backend.sessionStorage.set({
      [key]: {
        title: "Track",
        outputFormat: "mp4",
        segmentConcurrency: 3,
        trackQualityPreference: "1080",
        preferredQualityLabel: "1080p",
      },
    });

    const missingIdResponse = await backend.sendRuntimeMessage({
      type: "update-track-download-preferences",
      outputFormat: "mkv",
    });

    expect(missingIdResponse).toEqual({ ok: false });

    const invalidUpdateResponse = await backend.sendRuntimeMessage({
      type: "update-track-download-preferences",
      trackDownloadId: "prefs-1",
      outputFormat: "avi",
      segmentConcurrency: 99,
      trackQualityPreference: "4k-invalid",
      preferredQualityLabel: "x".repeat(150),
    });

    expect(invalidUpdateResponse).toEqual({ ok: true });

    expect(backend.sessionStorage.data.get(key)).toEqual({
      title: "Track",
      outputFormat: "mp4",
      segmentConcurrency: 10,
      trackQualityPreference: "1080",
      preferredQualityLabel: "x".repeat(100),
    });

    const validUpdateResponse = await backend.sendRuntimeMessage({
      type: "update-track-download-preferences",
      trackDownloadId: "prefs-1",
      outputFormat: "mkv",
      segmentConcurrency: 0,
      trackQualityPreference: " 720 ",
      preferredQualityLabel: "720p (1280×720)",
    });

    expect(validUpdateResponse).toEqual({ ok: true });

    expect(backend.sessionStorage.data.get(key)).toEqual({
      title: "Track",
      outputFormat: "mkv",
      segmentConcurrency: 1,
      trackQualityPreference: "720",
      preferredQualityLabel: "720p (1280×720)",
    });
  });

  it("normalizes legacy download-request fields and enforces the 10-option and height-label contracts", () => {
    const twelveValidChoices = Array.from({ length: 12 }, (_, index) => ({
      url: `https://media.example/${360 + index * 20}p/video.m3u8`,
      label: `${360 + index * 20}p`,
    }));

    const cappedNormalized = validatedDownloadRequest({
      url: "https://media.example/master.m3u8",
      selectedRendition: "https://media.example/720p/video.m3u8",
      renditions: twelveValidChoices,
    });

    expect(cappedNormalized).not.toBeNull();
    expect(Object.isFrozen(cappedNormalized)).toBe(true);

    expect(cappedNormalized?.selectedQualityUrl).toBe(
      "https://media.example/720p/video.m3u8",
    );

    expect(cappedNormalized?.qualityOptions).toHaveLength(10);

    const filteredLegacy = validatedDownloadRequest({
      url: "https://media.example/master.m3u8",
      selectedVariant: "https://media.example/480p/video.m3u8",
      renditions: [
        {
          url: "https://media.example/ignored-kbps.m3u8",
          label: "2500 kbps",
        },
        {
          url: "https://media.example/1080p/video.m3u8",
          label: "1080p (1920×1080)",
          audioUri: "http://127.0.0.1/unsafe-audio.m3u8",
        },
      ],
    });

    expect(filteredLegacy?.selectedQualityUrl).toBe(
      "https://media.example/480p/video.m3u8",
    );

    expect(filteredLegacy?.qualityOptions).toEqual([
      {
        url: "https://media.example/1080p/video.m3u8",
        label: "1080p (1920×1080)",
      },
    ]);
  });
});
