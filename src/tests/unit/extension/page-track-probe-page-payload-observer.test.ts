// @vitest-environment happy-dom
import { describe, expect, test, vi } from "vitest";
import { createPagePayloadObserver } from "../../../page-track-probe/page-payload-observer.ts";
import type { ObservedState } from "../../../page-track-probe/types.ts";

describe("page payload observation", () => {
  test("should cache valid API track envelopes for the active topic", async () => {
    history.replaceState(
      null,
      "",
      "/c/course-a/sections/section-a/lessons/topic-a",
    );

    const observedState: ObservedState = {
      apiTrackTemplate: null,
      genericTopicTemplate: null,
      spaceId: "",
      publishedSpaceOutlineFingerprint: "",
      scannedDomProps: false,
      scannedPerformanceResources: false,
      defaultApiEndpointFailed: false,
    };

    const stream = {
      url: "https://media.example.test/master.m3u8",
      mediaUrl: "",
      subtitles: [],
    };

    const emitCurrentTrackStream = vi.fn();

    const decodeApiTrackEnvelope = vi.fn().mockResolvedValue({
      validEnvelope: true,
      stream,
    });

    const observer = createPagePayloadObserver({
      observedState,
      cachedFileAttachmentsByTopicId: new Map(),
      cachedTopicDocumentsByTopicId: new Map(),
      knownTopicsById: new Map(),
      extractTopicsFromJson: vi.fn(),
      cacheExtractedStream: vi.fn(() => stream),
      collectSupplementaryLinkedPostUrls: vi.fn(() => []),
      observeSpaceAndFilesMetadata: vi.fn(),
      observeCurrentSpacePostDetail: vi.fn(),
      emitObservedMediaTracks: vi.fn(),
      decodeApiTrackEnvelope,
      emitPageTopicDocuments: vi.fn(),
      emitCurrentTrackStream,
    });

    observer.inspectGenericJsonResponse(
      "https://academy.example.test/internal_api/lessons/topic-a",
      '{"content":"encoded-track-envelope"}',
      { "x-request-source": "page-track-probe-test" },
    );

    await vi.waitFor(() => {
      expect(observedState.apiTrackTemplate).toEqual({
        url: "https://academy.example.test/internal_api/lessons/topic-a",
        headers: { "x-request-source": "page-track-probe-test" },
        withCredentials: true,
        topicIdToken: "topic-a",
      });
    });

    expect(decodeApiTrackEnvelope).toHaveBeenCalledWith(
      '{"content":"encoded-track-envelope"}',
      "topic-a",
    );

    expect(emitCurrentTrackStream).toHaveBeenCalledWith(stream);
  });
});
