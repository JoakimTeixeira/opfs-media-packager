import { test } from "vitest";
import assert from "node:assert/strict";
import {
  numericQualityOptions,
  mediaReferrerPolicy,
  masterUrlForDetectedManifest,
} from "../../../../lib/media/player-adapters.ts";

test("should map a numeric quality manifest to its master manifest", () => {
  const quality = "https://media.example.net/video-id/1080p/video.m3u8";

  assert.equal(
    masterUrlForDetectedManifest(quality),
    "https://media.example.net/video-id/playlist.m3u8",
  );

  assert.equal(
    masterUrlForDetectedManifest(
      "https://media.example.net/video-id/master.m3u8",
    ),
    "https://media.example.net/video-id/playlist.m3u8",
  );

  assert.equal(
    masterUrlForDetectedManifest("https://cdn.example/stream.m3u8"),
    null,
  );

  assert.equal(masterUrlForDetectedManifest("not a URL"), null);
});

test("should preserve quality query strings while rejecting malformed paths", () => {
  const url = "https://media.example.net/track/1080p/video.m3u8?token=abc#part";

  assert.equal(
    masterUrlForDetectedManifest(url),
    "https://media.example.net/track/playlist.m3u8?token=abc#part",
  );

  assert.equal(
    masterUrlForDetectedManifest(
      "https://media.example.net/track/1080p/video.m3u8x",
    ),
    null,
  );

  assert.equal(
    masterUrlForDetectedManifest("https://media.example.net/track/1080p/"),
    null,
  );
});

test("should list numeric quality options from master and playlist manifest URLs", () => {
  const options = numericQualityOptions(
    "https://media.example.net/track-id/master.m3u8?token=abc",
  );

  assert.deepEqual(
    options.map((option) => option.label),
    ["1080p", "720p", "480p", "360p", "240p"],
  );

  assert.equal(
    options[1]?.url,
    "https://media.example.net/track-id/720p/video.m3u8?token=abc",
  );

  assert.deepEqual(
    numericQualityOptions(
      "https://media.example.net/track-id/playlist.m3u8?token=abc",
    ).map((option) => option.label),
    ["1080p", "720p", "480p", "360p", "240p"],
  );

  assert.deepEqual(numericQualityOptions("https://cdn.example/video.ts"), []);

  assert.deepEqual(
    numericQualityOptions(
      "https://media.example.net/track/not-a-manifest.m3u8",
    ),
    [],
  );

  assert.deepEqual(numericQualityOptions("not a URL"), []);
});

test("should use the complete topic referer for a structured track stream", () => {
  const topicUrl = "https://training.example/courses/track/lessons/1?chapter=1";

  assert.equal(
    mediaReferrerPolicy(
      "https://media.example.net/video/720p/video.m3u8",
      topicUrl,
    ),
    "unsafe-url",
  );

  assert.equal(
    mediaReferrerPolicy("https://cdn.example/video.m3u8", topicUrl),
    "strict-origin-when-cross-origin",
  );

  assert.equal(
    mediaReferrerPolicy("not a URL", topicUrl),
    "strict-origin-when-cross-origin",
  );

  assert.equal(
    mediaReferrerPolicy(
      "https://media.example.net/video/720p/video.m3u8",
      "not a URL",
    ),
    "strict-origin-when-cross-origin",
  );
});
