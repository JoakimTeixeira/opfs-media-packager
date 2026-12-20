import assert from "node:assert/strict";
import { test } from "vitest";
import {
  extractManifestExpiryMs,
  isManifestUrlExpiring,
} from "../../../../lib/media/manifest-expiry.ts";

test("should extract expiry timestamps from signed CDN path tokens and query parameters", () => {
  const pathUrl =
    "https://cdn.example/exp=1800000000~acl=%2Fasset%2F%2A~hmac=deadbeef/asset/playlist.m3u8";

  assert.equal(extractManifestExpiryMs(pathUrl), 1_800_000_000_000);

  assert.equal(
    extractManifestExpiryMs("https://cdn.example/master.m3u8?exp=1800000100"),
    1_800_000_100_000,
  );

  assert.equal(
    extractManifestExpiryMs(
      "https://cdn.example/master.m3u8?Expires=1800000200",
    ),
    1_800_000_200_000,
  );

  assert.equal(
    extractManifestExpiryMs("https://cdn.example/master.m3u8?exp=12345"),
    null,
  );

  assert.equal(
    extractManifestExpiryMs("https://cdn.example/master.m3u8?exp=123456789"),
    null,
  );

  assert.equal(
    extractManifestExpiryMs("https://cdn.example/master.m3u8"),
    null,
  );

  assert.equal(extractManifestExpiryMs("not a url"), null);
});

test("should classify expired, within-buffer, valid, and non-expiring manifest URLs", () => {
  const nowMs = 1_800_000_000_000;

  const expiredUrl =
    "https://cdn.example/exp=1799999999~acl=%2Fasset%2F%2A/playlist.m3u8";

  const withinBufferUrl =
    "https://cdn.example/exp=1800000030~acl=%2Fasset%2F%2A/playlist.m3u8";

  const validUrl =
    "https://cdn.example/exp=1800003600~acl=%2Fasset%2F%2A/playlist.m3u8";

  assert.equal(isManifestUrlExpiring(expiredUrl, nowMs), true);
  assert.equal(isManifestUrlExpiring(withinBufferUrl, nowMs), true);
  assert.equal(isManifestUrlExpiring(validUrl, nowMs), false);

  assert.equal(
    isManifestUrlExpiring("https://cdn.example/plain.m3u8", nowMs),
    false,
  );
});
