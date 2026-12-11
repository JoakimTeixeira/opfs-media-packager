import { test } from "vitest";
import assert from "node:assert/strict";
import {
  extractNestedEmbedPlayerUrl,
  isDirectEmbedPlayerUrl,
  isEmbeddedVideoPlayerUrl,
  normalizeEmbedPlayerUrl,
  unwrapEmbedWrapperFallbackUrl,
} from "../../../../lib/media/embed-player-url.ts";

test("should normalize direct Vimeo, share UUID, and Iframely wrapper URLs safely", () => {
  assert.equal(
    normalizeEmbedPlayerUrl(
      "https://player.vimeo.com/video/900001001?app_id=990001",
    ),
    "https://player.vimeo.com/video/900001001?app_id=990001",
  );

  assert.equal(
    normalizeEmbedPlayerUrl("https://vimeo.com/900001001/abcdef1234"),
    "https://player.vimeo.com/video/900001001?h=abcdef1234",
  );

  assert.equal(
    normalizeEmbedPlayerUrl("https://vimeo.com/900001001?h=deadbeef"),
    "https://player.vimeo.com/video/900001001?h=deadbeef",
  );

  assert.equal(
    normalizeEmbedPlayerUrl(
      "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba?share=copy&h=feedface",
    ),
    "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba?h=feedface",
  );

  assert.equal(
    normalizeEmbedPlayerUrl(
      "https://www.vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba/",
    ),
    "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba",
  );

  // Iframely wrapping a direct Vimeo URL unwraps immediately to player.vimeo.com.
  assert.equal(
    normalizeEmbedPlayerUrl(
      `https://iframely.net/api/iframe?url=${encodeURIComponent("https://vimeo.com/900001001/abcdef1234")}&key=sample-key`,
    ),
    "https://player.vimeo.com/video/900001001?h=abcdef1234",
  );

  // Iframely wrapping a Vimeo share UUID preserves key when present and strips it when missing.
  assert.equal(
    normalizeEmbedPlayerUrl(
      `https://www.iframely.net/api/iframe?url=${encodeURIComponent("https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba?share=copy")}&key=sample-key`,
    ),
    "https://iframely.net/api/iframe?url=https%3A%2F%2Fvimeo.com%2Fshare%2F7e6826d4-4fc6-4d46-9f46-8ce56403e5ba&key=sample-key",
  );

  assert.equal(
    normalizeEmbedPlayerUrl(
      `https://iframely.net/api/iframe?url=${encodeURIComponent("https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba")}`,
    ),
    "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba",
  );

  // Reject non-Vimeo Iframely targets, HTTP schemes, and non-embed paths.
  for (const rejected of [
    `https://iframely.net/api/iframe?url=${encodeURIComponent("https://attacker.example/embed")}&key=sample-key`,
    `https://iframely.net/api/iframe?url=${encodeURIComponent("http://vimeo.com/900001001")}&key=sample-key`,
    "https://iframely.net/api/iframe?key=sample-key",
    "https://iframely.net/other?url=https%3A%2F%2Fvimeo.com%2F900001001",
    "https://player.vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba",
    "https://vimeo.com/channels/staff",
    "https://www.youtube.com/watch?v=123456",
    "http://player.vimeo.com/video/42",
    "not a url",
    null,
  ]) {
    assert.equal(normalizeEmbedPlayerUrl(rejected), null);
  }

  assert.equal(
    isEmbeddedVideoPlayerUrl("https://player.vimeo.com/video/42"),
    true,
  );

  assert.equal(
    isDirectEmbedPlayerUrl("https://player.vimeo.com/video/42"),
    true,
  );

  assert.equal(
    isDirectEmbedPlayerUrl(
      "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba",
    ),
    false,
  );

  assert.equal(isDirectEmbedPlayerUrl("https://attacker.example/video"), false);
});

test("should unwrap Iframely share fallbacks and extract nested direct player URLs from wrapper HTML", () => {
  const iframelyShare = `https://iframely.net/api/iframe?url=${encodeURIComponent("https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba")}&key=sample-key`;

  assert.equal(
    unwrapEmbedWrapperFallbackUrl(iframelyShare),
    "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba",
  );

  assert.equal(
    unwrapEmbedWrapperFallbackUrl("https://player.vimeo.com/video/42"),
    null,
  );

  assert.equal(unwrapEmbedWrapperFallbackUrl("not a url"), null);

  assert.equal(
    extractNestedEmbedPlayerUrl(
      '<div><iframe src="https://player.vimeo.com/video/900001099?h=cafe1234&amp;app_id=77"></iframe></div>',
      iframelyShare,
    ),
    "https://player.vimeo.com/video/900001099?h=cafe1234&app_id=77",
  );

  assert.equal(
    extractNestedEmbedPlayerUrl(
      '{"embed_url":"https:\\/\\/player.vimeo.com\\/video\\/900001088?h=feed&#x2F;ignored"}',
      "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba",
    ),
    "https://player.vimeo.com/video/900001088?h=feed%2Fignored",
  );

  assert.equal(
    extractNestedEmbedPlayerUrl(
      '<iframe src="https://[invalid"></iframe><div>https://player.vimeo.com/video/900001077</div>',
      "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba",
    ),
    "https://player.vimeo.com/video/900001077",
  );

  assert.equal(
    extractNestedEmbedPlayerUrl(
      '<iframe src="https://www.youtube.com/embed/abc12345"></iframe>',
      iframelyShare,
    ),
    null,
  );
});
