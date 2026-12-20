import { afterEach, describe, expect, it, vi } from "vitest";
import {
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
});
