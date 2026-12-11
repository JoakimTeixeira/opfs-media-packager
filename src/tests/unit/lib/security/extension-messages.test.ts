import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  isTrustedExtensionSender,
  isTrustedTrackSender,
  isTrustedTrackFrameSender,
  isTrustedApiTrackSender,
  validatedDownloadRequest,
} from "../../../../lib/security/extension-messages.ts";

test("should allow privileged actions only from this extension's own pages", () => {
  const extOrigin = "chrome-extension://extension/";

  const check = (sender: ExternalValue): boolean =>
    isTrustedExtensionSender(sender, "extension", extOrigin);

  const forgedFunctionSender = Object.assign(() => {}, {
    id: "extension",
    frameId: 0,
    url: `${extOrigin}src/popup.html`,
  });

  assert.equal(check(undefined), false);
  assert.equal(check(forgedFunctionSender), false);

  assert.equal(
    check({ id: "extension", url: `${extOrigin}src/popup.html` }),
    true,
  );

  assert.equal(
    check({ id: "extension", url: "https://attacker.example" }),
    false,
  );

  assert.equal(check({ id: "extension", url: 3 }), false);

  assert.equal(
    check({ id: "other-extension", url: `${extOrigin}src/popup.html` }),
    false,
  );
});

test("should restrict API and top-level course senders to frameId 0 and trusted routes", () => {
  const trackApiUrl = "https://training.example/courses/a";

  for (const [candidate, expected] of [
    [{ id: "extension", frameId: 0, url: trackApiUrl }, true],
    [{ id: "extension", frameId: 1, url: trackApiUrl }, false],
    [{ id: "other", frameId: 0, url: trackApiUrl }, false],
    [
      { id: "extension", frameId: 0, url: "https://training.example/other" },
      false,
    ],
    [null, false],
  ] as const) {
    assert.equal(isTrustedApiTrackSender(candidate, "extension"), expected);
  }

  for (const [candidate, expected] of [
    [
      {
        id: "extension",
        frameId: 0,
        url: "https://training.example/c/course/sections/one/lessons/two",
      },
      true,
    ],
    [
      {
        id: "extension",
        frameId: 1,
        url: "https://training.example/c/course/sections/one/lessons/two",
      },
      false,
    ],
    [
      {
        id: "extension",
        frameId: 0,
        url: "https://training.example/courses/a",
      },
      true,
    ],
    [
      { id: "extension", frameId: 0, url: "https://training.example/c/course" },
      true,
    ],
    [
      {
        id: "extension",
        frameId: 0,
        url: "https://training.example/c/events/live-session",
      },
      true,
    ],
    [
      {
        id: "extension",
        frameId: 0,
        url: "https://training.example/c/course/sections/one",
      },
      false,
    ],
  ] as const) {
    assert.equal(isTrustedTrackSender(candidate, "extension"), expected);
  }

  assert.equal(
    isTrustedTrackSender(
      {
        id: "other-extension",
        frameId: 0,
        url: "https://training.example/courses/a",
      },
      "extension",
    ),
    false,
  );

  assert.equal(isTrustedTrackSender(undefined, "extension"), false);
});

test("should allow hidden same-origin probe frames only via isTrustedTrackFrameSender", () => {
  for (const [candidate, expected] of [
    [
      {
        id: "extension",
        frameId: 0,
        url: "https://training.example/courses/a",
      },
      true,
    ],
    [
      {
        id: "extension",
        frameId: 42,
        url: "https://training.example/courses/a/1/2/3/conteudos?conteudo=7",
      },
      true,
    ],
    [
      {
        id: "extension",
        frameId: 42,
        url: "https://training.example/c/course/sections/one/lessons/two",
      },
      true,
    ],
    [
      {
        id: "extension",
        frameId: -1,
        url: "https://training.example/courses/a",
      },
      false,
    ],
    [
      { id: "other", frameId: 42, url: "https://training.example/courses/a" },
      false,
    ],
    [
      { id: "extension", frameId: 42, url: "https://attacker.example/other" },
      false,
    ],
    [
      {
        id: "extension",
        frameId: "0",
        url: "https://training.example/courses/a",
      },
      false,
    ],
  ] as const) {
    assert.equal(isTrustedTrackFrameSender(candidate, "extension"), expected);
  }

  assert.equal(isTrustedTrackFrameSender(null, "extension"), false);
});

test("should validate the download request once at the privileged boundary", () => {
  assert.equal(validatedDownloadRequest(undefined), null);

  const request = validatedDownloadRequest({
    url: "https://cdn.example/master.m3u8",
    selectedQualityUrl: "https://cdn.example/1080/video.m3u8",
    title: "x".repeat(300),
    sourceUrl: "https://course.example/page",
    sourceTabId: 7,
    outputFormat: "mp4",
    autoStart: true,
    subtitle: { url: "https://cdn.example/caption.vtt", language: "English" },
    qualityOptions: [
      {
        url: "https://cdn.example/720p/video.m3u8",
        label: "720p",
        audioUri: "https://cdn.example/audio/index.m3u8",
      },
      {
        url: "https://cdn.example/480p/video.m3u8",
        label: "480p",
        audioUri: "http://127.0.0.1/audio.m3u8",
      },
      { url: "https://cdn.example/invalid.m3u8", label: "Source playlist" },
    ],
  });

  assert.equal(request?.title.length, 240);
  assert.equal(request?.outputFormat, "mp4");
  assert.equal(request?.autoStart, true);
  assert.equal(request?.sourceTabId, 7);

  assert.deepEqual(request?.subtitle, {
    url: "https://cdn.example/caption.vtt",
    language: "English",
    label: "",
  });

  assert.deepEqual(request?.qualityOptions, [
    {
      url: "https://cdn.example/720p/video.m3u8",
      label: "720p",
      audioUri: "https://cdn.example/audio/index.m3u8",
    },
    { url: "https://cdn.example/480p/video.m3u8", label: "480p" },
  ]);

  assert.equal(Object.isFrozen(request), true);

  assert.equal(
    validatedDownloadRequest({
      url: "https://cdn.example/master.m3u8",
      selectedQualityUrl: "http://127.0.0.1/video.m3u8",
    }),
    null,
  );

  assert.equal(
    validatedDownloadRequest({
      url: "https://cdn.example/master.m3u8",
      selectedQualityUrl: "https://cdn.example/video.m3u8",
      subtitle: { url: "file:///caption.vtt" },
    }),
    null,
  );

  assert.deepEqual(
    validatedDownloadRequest({
      url: "https://cdn.example/master.m3u8",
      selectedVariant: "https://cdn.example/video.m3u8",
      sourceTabId: 0,
    }),
    {
      url: "https://cdn.example/master.m3u8",
      selectedQualityUrl: "https://cdn.example/video.m3u8",
      title: "",
      sourceUrl: "",
      sourceTabId: 0,
      selectedLabel: "",
      qualityOptions: [],
      downloadMode: "all",
      segmentConcurrency: 3,
      outputFormat: "mp4",
      autoStart: false,
      subtitle: null,
    },
  );

  // Boundary & sanitization checks for sourceTabId, qualityOptions cap/regex/trim, and invalid subtitle shapes.
  const elevenOptions = Array.from({ length: 11 }, (_, optionIndex) => ({
    url: `https://cdn.example/${optionIndex}.m3u8`,
    label: `  ${360 + optionIndex * 10}p (${optionIndex})  `,
  }));

  const capped = validatedDownloadRequest({
    url: "https://cdn.example/master.m3u8",
    selectedQualityUrl: "https://cdn.example/video.m3u8",
    sourceTabId: -1,
    qualityOptions: [
      null,
      "not-an-object",
      { url: "https://cdn.example/bad1.m3u8", label: "x720p" },
      { url: "https://cdn.example/bad2.m3u8", label: "720pHD" },
      { url: "https://cdn.example/trimmed.m3u8", label: " 1080p " },
      { url: "https://cdn.example/spaced.m3u8", label: "720p (1280×720)" },
      ...elevenOptions,
    ],
  });

  assert.equal(capped?.sourceTabId, null);

  assert.deepEqual(capped?.qualityOptions, [
    { url: "https://cdn.example/trimmed.m3u8", label: "1080p" },
    { url: "https://cdn.example/spaced.m3u8", label: "720p (1280×720)" },
    { url: "https://cdn.example/0.m3u8", label: "360p (0)" },
    { url: "https://cdn.example/1.m3u8", label: "370p (1)" },
    { url: "https://cdn.example/2.m3u8", label: "380p (2)" },
    { url: "https://cdn.example/3.m3u8", label: "390p (3)" },
  ]);

  const cappedPure = validatedDownloadRequest({
    url: "https://cdn.example/master.m3u8",
    selectedQualityUrl: "https://cdn.example/video.m3u8",
    sourceTabId: "7",
    qualityOptions: elevenOptions,
  });

  assert.equal(cappedPure?.sourceTabId, null);
  assert.equal(cappedPure?.qualityOptions.length, 10);

  assert.equal(
    validatedDownloadRequest({
      url: "https://cdn.example/master.m3u8",
      selectedQualityUrl: "https://cdn.example/video.m3u8",
      subtitle: "not-an-object",
    }),
    null,
  );

  const documentsRequest = validatedDownloadRequest({
    url: "",
    selectedQualityUrl: "",
    downloadMode: "documents",
    title: "1.1 Spec Driven Architecture",
    sourceUrl: "https://training.example/c/workshop/sections/1/lessons/1",
  });

  assert.equal(documentsRequest?.downloadMode, "documents");
  assert.equal(documentsRequest?.url, "");
  assert.equal(documentsRequest?.selectedQualityUrl, "");
  assert.equal(documentsRequest?.title, "1.1 Spec Driven Architecture");

  const unsafeDocumentsUrls = validatedDownloadRequest({
    url: "javascript:alert(1)",
    selectedQualityUrl: "http://127.0.0.1/video.m3u8",
    downloadMode: "documents",
  });

  assert.equal(unsafeDocumentsUrls?.url, "");
  assert.equal(unsafeDocumentsUrls?.selectedQualityUrl, "");

  assert.equal(
    validatedDownloadRequest({
      url: "",
      selectedQualityUrl: "https://cdn.example/video.m3u8",
      downloadMode: "all",
    }),
    null,
  );

  assert.equal(
    validatedDownloadRequest({
      url: "https://cdn.example/master.m3u8",
      selectedQualityUrl: "https://cdn.example/720p/video.m3u8",
      downloadMode: "videos",
      segmentConcurrency: 6,
    })?.segmentConcurrency,
    6,
  );

  assert.equal(
    validatedDownloadRequest({
      url: "https://cdn.example/master.m3u8",
      selectedQualityUrl: "https://cdn.example/720p/video.m3u8",
      segmentConcurrency: 99,
    })?.segmentConcurrency,
    10,
  );

  assert.equal(
    validatedDownloadRequest({
      url: "https://cdn.example/master.m3u8",
      selectedQualityUrl: "https://cdn.example/720p/video.m3u8",
      downloadMode: "videos",
    })?.downloadMode,
    "videos",
  );
});
