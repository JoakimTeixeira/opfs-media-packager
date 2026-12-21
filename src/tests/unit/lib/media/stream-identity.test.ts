import { test } from "vitest";
import assert from "node:assert/strict";
import {
  isDirectVideoUrl,
  streamIdentity,
} from "../../../../lib/media/stream-identity.ts";

test("should give a master manifest and its renditions one stream identity", () => {
  const master = "https://media.example.net/lesson/master.m3u8";
  const rendition = "https://media.example.net/lesson/720p/video.m3u8";

  assert.equal(streamIdentity(master), "https://media.example.net/lesson/");
  assert.equal(streamIdentity(rendition), streamIdentity(master));
});

test("should preserve distinct named playlists and reject malformed URLs", () => {
  assert.equal(
    streamIdentity("https://cdn.example/show/playlist_2.m3u8?token=1"),
    "https://cdn.example/show/playlist",
  );

  assert.equal(streamIdentity("not a URL"), null);
});

test("should give signed requests for one asset a stable identity", () => {
  const asset = "22222222-2222-4222-8222-222222222222";
  const first = `https://signed-media.example/token=first&path=%2F${asset}%2F&expires=1/${asset}/hls/playlist.m3u8`;
  const renewed = `https://signed-media.example/token=renewed&path=%2F${asset}%2F&expires=2/${asset}/hls/1080p/playlist.m3u8`;

  assert.equal(
    streamIdentity(first),
    "https://signed-media.example/signed-hls/22222222-2222-4222-8222-222222222222",
  );

  assert.equal(streamIdentity(renewed), streamIdentity(first));

  assert.equal(
    streamIdentity("https://signed-media.example/other/playlist.m3u8"),
    "https://signed-media.example/other/",
  );
});

test("should give Vimeo-style signed adaptive playlists for one asset a stable identity", () => {
  const asset = "c27b825d-0139-4d11-8a24-7de8da6f9cb9";
  const otherAsset = "d38c936e-1240-4e22-9b35-8ef9eb70acd0";

  const master = `https://vod-adaptive.example.net/exp=1797739228~acl=%2F${asset}%2Fpsid%3Dsession1%2F%2A~hmac=abc/${asset}/psid=session1/v2/playlist/av/primary/sub/329835020-pt-x-autogen/prot/cXNyPTE/playlist.m3u8?ext-subs=1`;

  const videoSub = `https://vod-adaptive.example.net/exp=1797739228~acl=%2F${asset}%2Fpsid%3Dsession1%2F%2A~hmac=abc/${asset}/psid=session1/v2/playlist/av/329835020/playlist.m3u8`;

  const audioSub = `https://vod-adaptive.example.net/exp=1797739228~acl=%2F${asset}%2Fpsid%3Dsession1%2F%2A~hmac=abc/${asset}/sep/video/audio/playlist.m3u8`;

  const renewed = `https://vod-adaptive.example.net/exp=1797800000~acl=%2F${asset}%2Fpsid%3Dsession2%2F%2A~hmac=def/${asset}/psid=session2/v2/playlist/av/primary/playlist.m3u8`;

  const parcel = `https://vod-adaptive.example.net/exp=1797800000~hmac=def/${asset}/parcel/playlist.m3u8`;

  const directV2 = `https://vod-adaptive.example.net/exp=1797800000~hmac=def/${asset}/v2/playlist/av/primary/playlist.m3u8`;

  const other = `https://vod-adaptive.example.net/exp=1797800000~hmac=def/${otherAsset}/psid=session2/v2/playlist/av/primary/playlist.m3u8`;

  const expected = `https://vod-adaptive.example.net/signed-hls/${asset}`;

  assert.equal(streamIdentity(master), expected);
  assert.equal(streamIdentity(videoSub), expected);
  assert.equal(streamIdentity(audioSub), expected);
  assert.equal(streamIdentity(renewed), expected);
  assert.equal(streamIdentity(parcel), expected);
  assert.equal(streamIdentity(directV2), expected);
  assert.notEqual(streamIdentity(other), expected);
});

test("should detect direct video file URLs across mp4, m4v, webm, and mov while rejecting non-video or invalid URLs", () => {
  assert.equal(
    isDirectVideoUrl("https://assets.example.net/recording-1.mp4"),
    true,
  );

  assert.equal(isDirectVideoUrl("http://cdn.example/clip.M4V?token=1"), true);

  assert.equal(isDirectVideoUrl("https://cdn.example/demo.webm"), true);
  assert.equal(isDirectVideoUrl("https://cdn.example/demo.mov"), true);
  assert.equal(isDirectVideoUrl("https://cdn.example/playlist.m3u8"), false);
  assert.equal(isDirectVideoUrl("https://cdn.example/pic.png"), false);
  assert.equal(isDirectVideoUrl("ftp://cdn.example/video.mp4"), false);
  assert.equal(isDirectVideoUrl("not a url"), false);
});
