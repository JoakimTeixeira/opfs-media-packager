import { test } from "vitest";
import assert from "node:assert/strict";
import { manifestMediaAuthorizationRule } from "../../../../lib/media/media-authorization.ts";

const extensionId = "abcdefghijklmnopqrstuvwxzyabcdef";
const topicUrl = "https://training.example/courses/track/lessons/1?chapter=1";

test("should authorize only the selected track media asset for extension fetches", () => {
  const rule = manifestMediaAuthorizationRule(
    "https://media.example.net/asset/720p/video.m3u8",
    topicUrl,
    extensionId,
  );

  assert.equal(rule?.action.requestHeaders[0]?.value, topicUrl);
  assert.equal(rule?.condition.urlFilter, "||media.example.net/asset/*");

  assert.deepEqual(rule, {
    id: 910001,
    priority: 1,
    action: {
      type: "modifyHeaders",
      requestHeaders: [
        {
          header: "referer",
          operation: "set",
          value: topicUrl,
        },
        {
          header: "origin",
          operation: "set",
          value: "https://training.example",
        },
      ],
    },
    condition: {
      urlFilter: "||media.example.net/asset/*",
      resourceTypes: ["xmlhttprequest", "other"],
    },
  });
});

test("should freeze the returned authorization rule", () => {
  const rule = manifestMediaAuthorizationRule(
    "https://media.example.net/asset/720p/video.m3u8",
    topicUrl,
    extensionId,
  );

  assert.equal(Object.isFrozen(rule), true);
  assert.equal(Object.isFrozen(rule?.action.requestHeaders), true);
});

test("should authorize master and playlist manifest files only inside their exact asset directory", () => {
  for (const filename of ["master.m3u8", "playlist.m3u8"]) {
    const rule = manifestMediaAuthorizationRule(
      `https://media.example.net/assets/track/${filename}`,
      topicUrl,
      extensionId,
    );

    assert.equal(
      rule?.condition.urlFilter,
      "||media.example.net/assets/track/*",
    );
  }
});

test("should accept only canonical rendition directory heights", () => {
  for (const height of ["100p", "720p", "9999p"]) {
    assert.ok(
      manifestMediaAuthorizationRule(
        `https://media.example.net/asset/${height}/video.m3u8`,
        topicUrl,
        extensionId,
      ),
    );
  }

  for (const height of ["99p", "10000p", "0720p", "720P", "none"]) {
    assert.equal(
      manifestMediaAuthorizationRule(
        `https://media.example.net/asset/${height}/video.m3u8`,
        topicUrl,
        extensionId,
      ),
      null,
    );
  }
});

test("should authorize sidebar track routes with signed-token HLS paths", () => {
  const sidebarTopicUrl =
    "https://training.example/c/sample-track/sections/101/lessons/1001";

  const rule = manifestMediaAuthorizationRule(
    "https://cdn.example.net/token_abc/11111111-1111-4111-8111-111111111111/hls/playlist.m3u8",
    sidebarTopicUrl,
    extensionId,
  );

  assert.equal(rule?.action.requestHeaders[0]?.value, sidebarTopicUrl);

  assert.equal(
    rule?.action.requestHeaders[1]?.value,
    "https://training.example",
  );

  assert.equal(
    rule?.condition.urlFilter,
    "||cdn.example.net/token_abc/11111111-1111-4111-8111-111111111111/hls/*",
  );
});

test("should refuse malformed or non-HLS authorization rules", () => {
  assert.equal(
    manifestMediaAuthorizationRule(
      "https://media.example.net/asset/720p/video.ts",
      topicUrl,
      extensionId,
    ),
    null,
  );

  assert.equal(
    manifestMediaAuthorizationRule(
      "https://media.example.net/asset/unrecognized/video.m3u8",
      topicUrl,
      extensionId,
    ),
    null,
  );

  assert.equal(
    manifestMediaAuthorizationRule(
      "https://media.example.net/asset/720p/video.m3u8/extra",
      topicUrl,
      extensionId,
    ),
    null,
  );

  assert.equal(
    manifestMediaAuthorizationRule(
      "https://media.example.net/",
      topicUrl,
      extensionId,
    ),
    null,
  );

  assert.equal(
    manifestMediaAuthorizationRule(
      "https://media.example.net/720p/video.m3u8",
      topicUrl,
      extensionId,
    ),
    null,
  );

  assert.equal(
    manifestMediaAuthorizationRule(
      "https://media.example.net/asset/720p/video.m3u8",
      "https://attacker.example/topic",
      extensionId,
    ),
    null,
  );

  assert.equal(
    manifestMediaAuthorizationRule(
      "https://media.example.net/asset/720p/video.m3u8",
      topicUrl,
      `${extensionId}a`,
    ),
    null,
  );

  assert.equal(
    manifestMediaAuthorizationRule(
      "https://media.example.net/asset/video.ts",
      topicUrl,
      extensionId,
    ),
    null,
  );

  assert.equal(
    manifestMediaAuthorizationRule(
      "https://media.example.net/asset/720p/video.m3u8",
      "not a URL",
      extensionId,
    ),
    null,
  );
});
