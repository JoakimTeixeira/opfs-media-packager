import { test } from "vitest";
import assert from "node:assert/strict";
import {
  isExtensionOwnedPageUrl,
  mergeDetectedStreams,
  type MergeableStream,
} from "../../../../lib/media/stream-collection.ts";

test("should identify extension pages without matching similarly named web pages", () => {
  const extensionOrigin = "chrome-extension://abcdefghijklmnop/";

  assert.equal(
    isExtensionOwnedPageUrl(
      `${extensionOrigin}src/index.html?track=fixture-track`,
      extensionOrigin,
    ),
    true,
  );

  assert.equal(
    isExtensionOwnedPageUrl(
      "https://example.test/chrome-extension://abcdefghijklmnop/",
      extensionOrigin,
    ),
    false,
  );

  assert.equal(
    isExtensionOwnedPageUrl("https://example.test/lesson", extensionOrigin),
    false,
  );
});

test("should merge signed observations of the same player", () => {
  const asset = "22222222-2222-4222-8222-222222222222";

  const streams = mergeDetectedStreams([
    {
      url: `https://signed-media.example/token=old/${asset}/hls/playlist.m3u8`,
      qualityOptions: [
        {
          url: `https://signed-media.example/token=old/${asset}/hls/1080p/video.m3u8`,
          label: "1080p (1920×1080)",
        },
        {
          url: `https://signed-media.example/token=old/${asset}/hls/720p/video.m3u8`,
          label: "720p (1280×720)",
        },
        {
          url: `https://signed-media.example/token=old/${asset}/hls/480p/video.m3u8`,
          label: "480p (854×480)",
        },
      ],
      subtitles: [{ url: "https://cdn.example/pt.vtt" }],
    },
    {
      url: `https://signed-media.example/token=new/${asset}/hls/720p/playlist.m3u8`,
      kind: "master",
      qualityOptions: [
        {
          url: `https://signed-media.example/token=new/${asset}/hls/1080p/video.m3u8`,
          label: "1080p (1920×1080)",
        },
        {
          url: `https://signed-media.example/token=new/${asset}/hls/720p/video.m3u8`,
          label: "720p (1280×720)",
        },
        {
          url: `https://signed-media.example/token=new/${asset}/hls/480p/video.m3u8`,
          label: "480p (854×480)",
        },
      ],
      subtitles: [{ url: "https://cdn.example/pt.vtt" }],
    },
  ]);

  assert.equal(streams.length, 1);
  assert.equal(streams[0]?.kind, "master");

  assert.deepEqual(
    streams[0]?.qualityOptions?.map((option) => option.label),
    ["1080p (1920×1080)", "720p (1280×720)", "480p (854×480)"],
  );

  assert.equal(streams[0]?.subtitles?.length, 1);
});

test("should retain distinct stream assets", () => {
  const streams = mergeDetectedStreams([
    { url: "https://cdn.example/one/playlist.m3u8" },
    { url: "https://cdn.example/two/playlist.m3u8" },
  ]);

  assert.equal(streams.length, 2);
});

test("should ignore incomplete observations and retain the richer non-master record", () => {
  const streams = mergeDetectedStreams([
    null,
    "not a stream",
    { key: "key-only" },
    { url: "https://cdn.example/asset/playlist.m3u8" },
    {
      url: "https://cdn.example/asset/720p/video.m3u8",
      kind: "media",
      qualityOptions: [
        { url: "https://cdn.example/720.m3u8", label: "720p" },
        { url: "https://cdn.example/720.m3u8", label: "720p" },
        {},
      ],
      subtitles: [{ url: "https://cdn.example/en.vtt" }, {}, null],
    },
  ] as unknown as readonly MergeableStream[]);

  assert.equal(streams.length, 2);
  assert.equal(streams[1]?.kind, "media");
  assert.equal(streams[1]?.qualityOptions?.length, 1);
  assert.equal(streams[1]?.subtitles?.length, 1);
});

test("should retain a master record while merging a later direct rendition", () => {
  const streams = mergeDetectedStreams([
    {
      url: "https://cdn.example/asset/master.m3u8",
      kind: "master",
      qualityOptions: [{ url: "https://cdn.example/720.m3u8", label: "720p" }],
    },
    {
      url: "https://cdn.example/asset/480p/video.m3u8",
      kind: "media",
      qualityOptions: [{ url: "https://cdn.example/480.m3u8", label: "480p" }],
    },
  ]);

  assert.equal(streams.length, 1);
  assert.equal(streams[0]?.kind, "master");
  assert.equal(streams[0]?.qualityOptions?.length, 2);
});

test("should keep a complete key fallback and a larger existing non-master observation", () => {
  const streams = mergeDetectedStreams([
    {},
    { key: "key-only" },
    {
      url: "https://cdn.example/asset/playlist.m3u8",
      kind: "media",
      qualityOptions: [
        { url: "https://cdn.example/360.m3u8" },
        { url: "https://cdn.example/480.m3u8", label: "480p" },
      ],
    },
    {
      url: "https://cdn.example/asset/720p/video.m3u8",
      kind: "media",
      qualityOptions: [{ url: "https://cdn.example/720.m3u8", label: "720p" }],
    },
  ]);

  assert.equal(streams.length, 2);
  assert.equal(streams[1]?.qualityOptions?.length, 3);
});

test("should merge Vimeo-style signed adaptive playlists and absorb master child playlists", () => {
  const asset = "c27b825d-0139-4d11-8a24-7de8da6f9cb9";
  const videoChildUrl = "https://cdn.example/renditions/1080p-stream.m3u8";
  const audioChildUrl = "https://cdn.example/renditions/audio-pt.m3u8";
  const subtitleChildUrl = "https://cdn.example/renditions/subs-pt.m3u8";
  const unrelatedUrl = "https://cdn.example/other-video/master.m3u8";

  const streams = mergeDetectedStreams([
    {
      url: `https://vod-adaptive.example.net/exp=1~hmac=a/${asset}/psid=one/v2/playlist/av/primary/playlist.m3u8`,
      kind: "master",
      qualityOptions: [
        {
          url: "https://cdn.example/renditions/1080p.m3u8",
          label: "1080p (1920×1080)",
        },
      ],
    },
    {
      url: `https://vod-adaptive.example.net/exp=2~hmac=b/${asset}/psid=two/v2/playlist/av/secondary/playlist.m3u8`,
      kind: "media",
      qualityOptions: [],
    },
    {
      url: "https://cdn.example/main/master.m3u8",
      kind: "master",
      qualityOptions: [
        {
          url: videoChildUrl,
          label: "1080p (1920×1080)",
          audioUri: audioChildUrl,
        },
      ],
      subtitles: [{ url: subtitleChildUrl }],
    },
    { url: videoChildUrl, kind: "media", qualityOptions: [] },
    { url: audioChildUrl, kind: "media", qualityOptions: [] },
    { url: subtitleChildUrl, kind: "media", qualityOptions: [] },
    { url: unrelatedUrl, kind: "master", qualityOptions: [] },
  ]);

  assert.equal(streams.length, 3);
  assert.equal(streams[0]?.kind, "master");
  assert.equal(streams[1]?.url, "https://cdn.example/main/master.m3u8");
  assert.equal(streams[2]?.url, unrelatedUrl);
});
