import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyRefreshedExtraVideoToPlan,
  applyRefreshedPrimaryVideoToPlan,
  isTrackVideoManifestExpiring,
  refreshTrackVideoEmbedStream,
} from "../../../app/embed-stream-refresh.ts";
import type { TrackTopicDownload } from "../../../app/track-download-types.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("embed stream refresh", () => {
  it("returns null when embedUrl is missing or background returns no stream", async () => {
    const sendMessage = vi.fn(async () => ({ stream: null }));

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    expect(
      await refreshTrackVideoEmbedStream(
        { url: "https://media.example/a.m3u8" },
        {},
      ),
    ).toBeNull();

    expect(sendMessage).not.toHaveBeenCalled();

    expect(
      await refreshTrackVideoEmbedStream(
        {
          url: "https://media.example/expired.m3u8",
          embedUrl: "https://player.vimeo.com/video/12345678",
        },
        {},
      ),
    ).toBeNull();

    expect(sendMessage).toHaveBeenCalledOnce();
  });

  it("merges refreshed stream URL, qualities, and subtitles while preserving fallback subtitles", async () => {
    const sendMessage = vi.fn(async () => ({
      stream: {
        url: "https://cdn.example/fresh/master.m3u8",
        embedUrl: "https://player.vimeo.com/video/12345678",
        kind: "master",
        qualityOptions: [
          { label: "1080p", uri: "https://cdn.example/fresh/1080.m3u8" },
        ],
        subtitles: [],
      },
    }));

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    const original: TrackTopicDownload = {
      topicIndex: 2,
      title: "2.7 Clustering",
      url: "https://cdn.example/expired/master.m3u8",
      embedUrl: "https://player.vimeo.com/video/12345678",
      sourceUrl: "https://training.example/c/geo/sections/2/lessons/7",
      kind: "master",
      subtitles: [
        { url: "https://cdn.example/sub.vtt", language: "pt-BR", label: "PT" },
      ],
    };

    const refreshed = await refreshTrackVideoEmbedStream(original, {
      sourceTabId: 9,
    });

    expect(refreshed).toMatchObject({
      topicIndex: 2,
      url: "https://cdn.example/fresh/master.m3u8",
      embedUrl: "https://player.vimeo.com/video/12345678",
      kind: "master",
      subtitles: [
        { url: "https://cdn.example/sub.vtt", language: "pt-BR", label: "PT" },
      ],
    });

    expect(sendMessage).toHaveBeenCalledWith({
      type: "refresh-embed-stream",
      embedUrl: "https://player.vimeo.com/video/12345678",
      sourceUrl: "https://training.example/c/geo/sections/2/lessons/7",
      title: "2.7 Clustering",
      sourceTabId: 9,
    });

    const updatedPlan = applyRefreshedPrimaryVideoToPlan(
      {
        title: "GEO",
        topics: [
          { topicIndex: 1, url: "https://cdn.example/other.m3u8" },
          original,
        ],
      },
      refreshed!,
    );

    expect(updatedPlan?.topics?.[0]?.url).toBe(
      "https://cdn.example/other.m3u8",
    );

    expect(updatedPlan?.topics?.[1]?.url).toBe(
      "https://cdn.example/fresh/master.m3u8",
    );
  });

  it("detects expiring primary and quality URLs and refreshes from sourceUrl alone", async () => {
    const nowMs = 1_800_000_000_000;

    expect(
      isTrackVideoManifestExpiring(
        {
          url: "https://cdn.example/exp=1799999900~acl=%2Fa/playlist.m3u8",
        },
        nowMs,
      ),
    ).toBe(true);

    expect(
      isTrackVideoManifestExpiring(
        {
          url: "https://cdn.example/plain/playlist.m3u8",
          qualityOptions: [
            {
              label: "720p",
              url: "https://cdn.example/exp=1799999900~acl=%2Fa/720.m3u8",
            },
          ],
        },
        nowMs,
      ),
    ).toBe(true);

    expect(
      isTrackVideoManifestExpiring(
        {
          url: "https://cdn.example/exp=1800003600~acl=%2Fa/playlist.m3u8",
        },
        nowMs,
      ),
    ).toBe(false);

    const sendMessage = vi.fn(async () => ({
      stream: {
        url: "https://cdn.example/exp=1800003600~acl=%2Fa/fresh.m3u8",
        kind: "master",
        qualityOptions: [],
        subtitles: [],
      },
    }));

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    const refreshed = await refreshTrackVideoEmbedStream(
      {
        title: "2.7 Clustering",
        url: "https://cdn.example/exp=1799999900~acl=%2Fa/playlist.m3u8",
        sourceUrl: "https://training.example/c/geo/sections/2/lessons/7",
      },
      { sourceTabId: 4 },
    );

    expect(refreshed?.url).toBe(
      "https://cdn.example/exp=1800003600~acl=%2Fa/fresh.m3u8",
    );

    expect(sendMessage).toHaveBeenCalledWith({
      type: "refresh-embed-stream",
      embedUrl: "",
      sourceUrl: "https://training.example/c/geo/sections/2/lessons/7",
      title: "2.7 Clustering",
      sourceTabId: 4,
    });
  });

  it("includes trackTopic metadata when available and updates extra videos in place", async () => {
    const trackTopic = {
      id: "topic-2",
      url: "https://training.example/c/geo/sections/2/lessons/7",
      fileTitle: "2.7 Clustering",
      folderPath: ["2. Section"],
    };

    const sendMessage = vi.fn(async () => ({
      stream: {
        url: "https://cdn.example/fresh-extra.m3u8",
        embedUrl: "https://player.vimeo.com/video/33333333",
        kind: "master",
        qualityOptions: [],
        subtitles: [],
      },
    }));

    vi.stubGlobal("chrome", { runtime: { sendMessage } });

    const plan = {
      title: "GEO",
      trackUrl: "https://training.example/c/geo/sections/1/lessons/1",
      sourceTabId: 8,
      topics: [
        {
          topicIndex: 2,
          url: "https://cdn.example/primary.m3u8",
          trackTopic,
          extraVideos: [
            {
              url: "https://cdn.example/stale-extra.m3u8",
              title: "Bonus",
            },
            {
              url: "https://cdn.example/other-extra.m3u8",
              title: "Keep",
            },
          ],
        },
      ],
    };

    const refreshed = await refreshTrackVideoEmbedStream(
      { topicIndex: 2, url: "https://cdn.example/stale-extra.m3u8" },
      plan,
      { isPrimary: false, forceRescan: true },
    );

    expect(sendMessage).toHaveBeenCalledWith({
      type: "refresh-embed-stream",
      embedUrl: "",
      sourceUrl: "",
      title: "",
      sourceTabId: 8,
      trackTopic,
      trackUrl: "https://training.example/c/geo/sections/1/lessons/1",
      isPrimary: false,
      forceRescan: true,
    });

    const updatedPlan = applyRefreshedExtraVideoToPlan(
      plan,
      refreshed!,
      "https://cdn.example/stale-extra.m3u8",
    );

    expect(updatedPlan?.topics?.[0]?.extraVideos?.[0]?.url).toBe(
      "https://cdn.example/fresh-extra.m3u8",
    );

    expect(updatedPlan?.topics?.[0]?.extraVideos?.[1]?.url).toBe(
      "https://cdn.example/other-extra.m3u8",
    );
  });
});
