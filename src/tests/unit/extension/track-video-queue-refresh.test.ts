// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createTrackVideoQueue } from "../../../app/track-video-queue.ts";
import type { TrackDownloadPlan } from "../../../app/track-download-types.ts";

describe("track video queue refresh escalation", () => {
  it("forces a rescan retry when a proactively refreshed stream still fails and updates extra videos in the plan", async () => {
    const trackTopic = {
      id: "topic-3",
      url: "https://training.example/c/geo/sections/3/lessons/1",
      fileTitle: "3.1 UCP",
      folderPath: ["3. Section"],
    };

    const topic = {
      topicIndex: 0,
      title: "3.1 UCP",
      url: "https://media.example/exp=1000000000~acl=%2Fa/playlist.m3u8",
      sourceUrl: trackTopic.url,
      trackTopic,
      extraVideos: [
        {
          url: "https://media.example/stale-extra.m3u8",
          title: "Bonus",
        },
      ],
    };

    const appState = {
      trackVideoActive: false,
      trackVideoSkipped: false,
      currentTrackResourceId: null as string | null,
      currentTrackTopicOrder: 0,
      trackDownloadCancelled: false,
      activeTrackDownload: {
        title: "GEO",
        trackUrl: "https://training.example/c/geo/sections/1/lessons/1",
        topics: [topic],
      } as TrackDownloadPlan | null,
    };

    const download = vi
      .fn()
      .mockRejectedValueOnce(new Error("HTTP 403"))
      .mockResolvedValueOnce({
        outcome: "completed" as const,
        savedFilename: "3.1 UCP.mp4",
        skipped: false,
      })
      .mockRejectedValueOnce(new Error("HTTP 403"))
      .mockResolvedValueOnce({
        outcome: "completed" as const,
        savedFilename: "3.1.1 Material Extra - Bonus.mp4",
        skipped: false,
      });

    const queue = createTrackVideoQueue({
      appState,
      videoDownloader: {
        downloadDirectTrackVideo: download,
        runHlsTrackVideo: download,
      },
      collectDocumentSourceUrls: () => [],
      trackResourceId: (
        order: number,
        kind: "video" | "subtitle",
        ordinal: number,
      ) => `${order}:${kind}:${ordinal}`,
      setTrackResourceProgress: vi.fn(),
      setStatus: vi.fn(),
      skipVideoButton: document.createElement("button"),
    });

    const sendMessage = vi
      .fn()
      .mockResolvedValueOnce({
        stream: {
          url: "https://media.example/still-bad.m3u8",
          kind: "master",
          qualityOptions: [],
          subtitles: [],
        },
      })
      .mockResolvedValueOnce({
        stream: {
          url: "https://media.example/rescanned-primary.m3u8",
          kind: "master",
          qualityOptions: [],
          subtitles: [],
        },
      })
      .mockResolvedValueOnce({
        stream: {
          url: "https://media.example/fresh-extra.m3u8",
          kind: "master",
          qualityOptions: [],
          subtitles: [],
        },
      });

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    try {
      expect(
        await queue.runTrackTopicVideos(
          topic,
          appState.activeTrackDownload!,
          [],
          { hadContent: false, downloadedAny: false, skippedVideoCount: 0 },
        ),
      ).toBe(true);

      expect(sendMessage).toHaveBeenCalledTimes(3);

      expect(sendMessage.mock.calls[1]?.[0]).toMatchObject({
        type: "refresh-embed-stream",
        forceRescan: true,
        isPrimary: true,
        trackTopic,
      });

      expect(appState.activeTrackDownload?.topics?.[0]?.url).toBe(
        "https://media.example/rescanned-primary.m3u8",
      );

      expect(
        appState.activeTrackDownload?.topics?.[0]?.extraVideos?.[0]?.url,
      ).toBe("https://media.example/fresh-extra.m3u8");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
