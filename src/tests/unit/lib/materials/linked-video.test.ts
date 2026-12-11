import { test } from "vitest";
import assert from "node:assert/strict";
import {
  isOtherTrackUrl,
  isSameSiteHost,
  isSupplementaryLinkedPostUrl,
  scoreLinkedVideoUrl,
} from "../../../../lib/materials/linked-video.ts";

const currentTopicUrl =
  "https://training.example.com.br/c/main-track/sections/1/lessons/10";

test("should recognize hosts sharing the same registrable site domain", () => {
  assert.equal(
    isSameSiteHost("app.training.example.com.br", "training.example.com.br"),
    true,
  );

  assert.equal(isSameSiteHost("a.example.com", "b.example.com"), true);
  assert.equal(isSameSiteHost("example.com", "other.com"), false);
  assert.equal(isSameSiteHost("localhost", "localhost"), false);
});

test("should rank video embeds and same-site post links above unrelated links", () => {
  assert.equal(
    scoreLinkedVideoUrl(
      "https://player.vimeo.com/video/12345",
      currentTopicUrl,
    ),
    35,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://cdn.other.example/embed/video-1",
      currentTopicUrl,
    ),
    32,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://training.example.com.br/c/main-track/sections/2/lessons/99",
      currentTopicUrl,
    ),
    30,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://training.example.com.br/c/workshops/live-session",
      currentTopicUrl,
    ),
    25,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://training.example.com.br/posts/recording-1",
      currentTopicUrl,
    ),
    18,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://training.example.com.br/about",
      currentTopicUrl,
    ),
    0,
  );
});

test("should reject same-page links, static assets, account routes, and unsafe URLs", () => {
  assert.equal(scoreLinkedVideoUrl(currentTopicUrl, currentTopicUrl), 0);

  assert.equal(
    scoreLinkedVideoUrl(
      "https://training.example.com.br/img.png",
      currentTopicUrl,
    ),
    0,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://training.example.com.br/settings/profile",
      currentTopicUrl,
    ),
    0,
  );

  assert.equal(
    scoreLinkedVideoUrl("http://insecure.example/video", currentTopicUrl),
    0,
  );

  assert.equal(
    scoreLinkedVideoUrl("https://user:pass@vimeo.com/123", currentTopicUrl),
    0,
  );

  assert.equal(
    scoreLinkedVideoUrl("https://other.example/posts/1", currentTopicUrl),
    0,
  );

  assert.equal(scoreLinkedVideoUrl("not a url", "not a url"), 0);

  assert.equal(
    scoreLinkedVideoUrl(
      "https://www.youtube.com/embed/vid11111111?rel=0",
      currentTopicUrl,
    ),
    0,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://m.youtube.com/watch?v=vid44444444",
      currentTopicUrl,
    ),
    0,
  );

  assert.equal(
    scoreLinkedVideoUrl("https://youtu.be/vid22222222", currentTopicUrl),
    0,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://www.youtube-nocookie.com/embed/9yB7DYq1PNs",
      currentTopicUrl,
    ),
    0,
  );
});

test("should identify links pointing to a different track while preserving supplementary articles", () => {
  assert.equal(
    isOtherTrackUrl(
      "https://training.example.com.br/c/other-track/sections/1/lessons/5",
      currentTopicUrl,
    ),
    true,
  );

  assert.equal(
    isOtherTrackUrl(
      "https://training.example.com.br/c/other-track/sections",
      currentTopicUrl,
    ),
    true,
  );

  assert.equal(
    isOtherTrackUrl(
      "https://training.example.com.br/c/other-track",
      currentTopicUrl,
    ),
    true,
  );

  assert.equal(
    isOtherTrackUrl(
      "https://training.example.com.br/courses/other-track?conteudo=1",
      "https://training.example.com.br/courses/enterprise?conteudo=1",
    ),
    true,
  );

  assert.equal(
    isOtherTrackUrl(
      "https://training.example.com.br/c/main-track/sections/2/lessons/99",
      currentTopicUrl,
    ),
    false,
  );

  assert.equal(
    isOtherTrackUrl(
      "https://training.example.com.br/c/community-events/session-1",
      currentTopicUrl,
    ),
    false,
  );

  assert.equal(
    isOtherTrackUrl(
      "https://other.example/c/other-track/sections/1/lessons/5",
      currentTopicUrl,
    ),
    false,
  );

  assert.equal(isOtherTrackUrl("not-a-url", currentTopicUrl), false);
});

test("should identify same-origin supplementary posts while excluding sibling topics and other tracks", () => {
  assert.equal(
    isSupplementaryLinkedPostUrl(
      "https://training.example.com.br/c/community-events/session-1",
      currentTopicUrl,
    ),
    true,
  );

  assert.equal(
    isSupplementaryLinkedPostUrl(
      "https://training.example.com.br/c/other-track/sections/1/lessons/5",
      currentTopicUrl,
    ),
    false,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://training.example.com.br/c/other-track/sections/1/lessons/5",
      currentTopicUrl,
    ),
    0,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://training.example.com.br/c/other-track/sections",
      currentTopicUrl,
    ),
    0,
  );

  assert.equal(
    scoreLinkedVideoUrl(
      "https://training.example.com.br/c/other-track",
      currentTopicUrl,
    ),
    0,
  );

  assert.equal(
    isSupplementaryLinkedPostUrl(
      "https://training.example.com.br/c/main-track/sections/2/lessons/99",
      currentTopicUrl,
    ),
    false,
  );

  assert.equal(
    isSupplementaryLinkedPostUrl(
      "https://training.example.com.br/courses/enterprise?conteudo=2",
      "https://training.example.com.br/courses/enterprise?conteudo=1",
    ),
    false,
  );

  assert.equal(
    isSupplementaryLinkedPostUrl(
      "https://training.example.com.br/courses/other-track?conteudo=1",
      "https://training.example.com.br/courses/enterprise?conteudo=1",
    ),
    false,
  );

  assert.equal(
    isSupplementaryLinkedPostUrl(
      "https://other.example/c/eventos/live-1",
      currentTopicUrl,
    ),
    false,
  );

  assert.equal(
    isSupplementaryLinkedPostUrl(
      "https://training.example.com.br/about",
      currentTopicUrl,
    ),
    false,
  );
});
