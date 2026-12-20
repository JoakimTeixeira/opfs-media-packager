import { describe, expect, it, vi } from "vitest";
import {
  inspectProbeJob,
  normalizeSupplementaryProbeJobs,
} from "../../../background/track-probe-job.ts";
import type { ProbedStream, TrackScan } from "../../../background/types.ts";

function buildMockStream(url: string, title: string): ProbedStream {
  return {
    key: `key:${url}`,
    url,
    host: "media.example",
    title,
    sourceUrl: "https://training.example/c/sample/sections/1/lessons/10",
    kind: "master",
    qualityOptions: [],
    subtitles: [],
    detectedAt: 0,
  };
}

describe("track probe job supplementary streams", () => {
  it("normalizes valid supplementary streams and drops empty or unsafe entries", () => {
    const normalized = normalizeSupplementaryProbeJobs([
      null,
      { url: "javascript:alert(1)" },
      {
        mediaUrl: "https://media.example/extra-1/playlist.m3u8",
        linkedTitle: "Extra One",
        sourceUrl: "https://training.example/c/weekly/extra-one",
        subtitles: [],
      },
      {
        embedUrl: "https://player.vimeo.com/video/12345678",
        linkedTitle: "Embedded Talk",
        sourceUrl: "https://training.example/c/weekly/extra-two",
      },
    ]);

    expect(normalized).toHaveLength(2);

    expect(normalized[0]).toMatchObject({
      rawUrl: "https://media.example/extra-1/playlist.m3u8",
      linkedTitle: "Extra One",
      sourceUrl: "https://training.example/c/weekly/extra-one",
    });

    expect(normalized[1]).toMatchObject({
      rawUrl: "",
      embedUrl: "https://player.vimeo.com/video/12345678",
      linkedTitle: "Embedded Talk",
    });
  });

  it("stores primary stream first, merges supplementary streams with linkedPostMode, and increments count once", async () => {
    const calls: string[] = [];

    const storeDiscoveredTopic = vi.fn(async (_scanId, _index, stream) => {
      calls.push(stream.url);
    });

    const storeDiscoveredTopicAndAdvance = vi.fn(async () => {});
    const incrementCheckedTopicCount = vi.fn(async () => null);

    const buildProbedStream = vi.fn(
      async (rawUrl, _source, _subs, _rule, title) =>
        buildMockStream(rawUrl, title),
    );

    const resolveEmbedPlayerStream = vi.fn(async () => null);

    const scan: TrackScan = {
      id: "scan-1",
      title: "Sample Track",
      status: "scanning",
      topics: [
        {
          id: "10",
          url: "https://training.example/c/sample/sections/1/lessons/10",
          fileTitle: "1.1 Main Topic",
          folderPath: ["Sample Track", "1. Module"],
        },
      ],
      discovered: [],
      nextTopicIndex: 0,
      currentTopicIndex: null,
      startedAt: 0,
    };

    await inspectProbeJob({
      job: {
        topicIndex: 0,
        rawUrl: "https://media.example/main/playlist.m3u8",
        subtitles: [],
        linkedTitle: "",
        sourceUrl: "https://training.example/c/sample/sections/1/lessons/10",
        supplementaryStreams: [
          {
            rawUrl: "https://media.example/extra-1/playlist.m3u8",
            subtitles: [],
            linkedTitle: "Extra One",
            sourceUrl: "https://training.example/c/weekly/extra-one",
          },
          {
            rawUrl: "https://media.example/extra-2/playlist.m3u8",
            subtitles: [],
            linkedTitle: "Extra Two",
            sourceUrl: "https://training.example/c/weekly/extra-two",
          },
        ],
      },
      scan,
      scanId: scan.id,
      sourceUrl: "https://training.example/c/sample",
      tabId: 1,
      ruleId: 100,
      incrementCheckedTopicCount,
      storeDiscoveredTopic,
      storeDiscoveredTopicAndAdvance,
      documentsOnlyStream: () => buildMockStream("", "Docs"),
      buildProbedStream,
      resolveEmbedPlayerStream,
    });

    expect(calls).toEqual([
      "https://media.example/main/playlist.m3u8",
      "https://media.example/extra-1/playlist.m3u8",
      "https://media.example/extra-2/playlist.m3u8",
    ]);

    expect(storeDiscoveredTopicAndAdvance).not.toHaveBeenCalled();

    expect(storeDiscoveredTopic).toHaveBeenNthCalledWith(
      1,
      scan.id,
      0,
      expect.objectContaining({
        url: "https://media.example/main/playlist.m3u8",
      }),
    );

    expect(storeDiscoveredTopic).toHaveBeenNthCalledWith(
      2,
      scan.id,
      0,
      expect.objectContaining({
        url: "https://media.example/extra-1/playlist.m3u8",
        linkedTitle: "Extra One",
      }),
      { appendDistinctVideo: true, linkedPostMode: true },
    );

    expect(storeDiscoveredTopic).toHaveBeenNthCalledWith(
      3,
      scan.id,
      0,
      expect.objectContaining({
        url: "https://media.example/extra-2/playlist.m3u8",
        linkedTitle: "Extra Two",
      }),
      { appendDistinctVideo: true, linkedPostMode: true },
    );

    expect(incrementCheckedTopicCount).toHaveBeenCalledOnce();
  });
});
