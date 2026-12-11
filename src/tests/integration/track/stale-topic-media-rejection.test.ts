import type { ExternalValue } from "../../../lib/security/external-values.ts";
import { test, assert } from "vitest";
import { harness, extSender } from "./__mocks__/headless-track-scan-setup.ts";
import { EXT_ID, TRACK_ORIGIN } from "./__mocks__/headless-track-scan-types.ts";

test("should reject video, subtitle, and companion documents sent after their Topic navigates away", async () => {
  harness.reset();
  const tabId = 95;
  const previousUrl = `${TRACK_ORIGIN}/c/sample-track/sections/1/lessons/1`;
  const currentUrl = `${TRACK_ORIGIN}/c/sample-track/sections/1/lessons/2`;

  const previousSender = {
    id: EXT_ID,
    tab: { id: tabId },
    frameId: 0,
    url: previousUrl,
  };

  const currentSender = { ...previousSender, url: currentUrl };

  harness.tabs.set(tabId, {
    id: tabId,
    url: previousUrl,
    title: "First Topic",
  });

  await harness.sendRuntimeMessage(
    { type: "page-location", url: previousUrl },
    previousSender,
  );

  harness.tabs.set(tabId, {
    id: tabId,
    url: currentUrl,
    title: "Second Topic",
  });

  await harness.sendRuntimeMessage(
    { type: "page-location", url: currentUrl },
    currentSender,
  );

  const delayedStream = await harness.sendRuntimeMessage(
    {
      type: "page-track-stream",
      pageUrl: previousUrl,
      stream: {
        mediaUrl: "https://media.example.net/old/master.m3u8",
        sourceUrl: previousUrl,
      },
    },
    previousSender,
  );

  const delayedSubtitle = await harness.sendRuntimeMessage(
    {
      type: "page-subtitle-tracks",
      pageUrl: previousUrl,
      tracks: [
        {
          url: "https://media.example.net/old.vtt",
          language: "English",
          label: "English",
        },
      ],
    },
    previousSender,
  );

  const delayedDocuments = await harness.sendRuntimeMessage(
    {
      type: "page-topic-documents",
      pageUrl: previousUrl,
      sourceUrl: previousUrl,
      documents: {
        markdown: "# First Topic\\n",
        images: [],
        pdfs: [],
        diagrams: [],
        slides: [],
      },
    },
    previousSender,
  );

  assert.notStrictEqual(delayedStream?.ok, true);
  assert.notStrictEqual(delayedSubtitle?.ok, true);
  assert.notStrictEqual(delayedDocuments?.ok, true);

  const state = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  )) as {
    streams?: readonly ExternalValue[];
    subtitles?: readonly ExternalValue[];
    documents?: ExternalValue;
  };

  assert.strictEqual(state.streams?.length, 0);
  assert.strictEqual(state.subtitles?.length, 0);
  assert.strictEqual(state.documents, undefined);
});

test("should discard an embedded video when its Topic navigates during media resolution", async () => {
  harness.reset();

  const tabId = 96;
  const previousUrl = `${TRACK_ORIGIN}/c/sample-track/sections/1/lessons/1`;
  const currentUrl = `${TRACK_ORIGIN}/c/sample-track/sections/1/lessons/2`;
  const embedUrl = "https://player.vimeo.com/video/900001001?app_id=990001";

  const pageSender = {
    id: EXT_ID,
    tab: { id: tabId },
    frameId: 0,
    url: previousUrl,
  };

  harness.tabs.set(tabId, {
    id: tabId,
    url: previousUrl,
    title: "First Topic",
  });

  await harness.sendRuntimeMessage(
    { type: "page-location", url: previousUrl },
    pageSender,
  );

  const embedResponse = { release: (): void => {} };
  const embedFetch = { reportStarted: (): void => {} };

  const embedResponseReady = new Promise<void>((resolve) => {
    embedFetch.reportStarted = resolve;
  });

  const embedResponseGate = new Promise<void>((resolve) => {
    embedResponse.release = resolve;
  });

  harness.setFetchHandler(async (url) => {
    if (url.startsWith("https://player.vimeo.com/video/900001001")) {
      embedFetch.reportStarted();
      await embedResponseGate;

      return new Response(
        `<script>window.playerConfig = {"video":{"title":"Anonymous Topic"},"request":{"files":{"hls":{"default_cdn":"primary","cdns":{"primary":{"url":"https://media.example.net/anonymous/master.m3u8"}}}}}};</script>`,
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }

    if (url === "https://media.example.net/anonymous/master.m3u8") {
      return new Response(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\n720p.m3u8\n",
        {
          status: 200,
          headers: { "content-type": "application/vnd.apple.mpegurl" },
        },
      );
    }

    return new Response("Not found", { status: 404 });
  });

  const pendingDetection = harness.sendRuntimeMessage(
    {
      type: "page-track-stream",
      pageUrl: previousUrl,
      stream: { embedUrl, sourceUrl: previousUrl },
    },
    pageSender,
  );

  await embedResponseReady;

  harness.tabs.set(tabId, {
    id: tabId,
    url: currentUrl,
    title: "Second Topic",
  });

  await harness.sendRuntimeMessage(
    { type: "page-location", url: currentUrl },
    { ...pageSender, url: currentUrl },
  );

  embedResponse.release();
  await pendingDetection;

  const savedState = harness.sessionStore.get(`detections:${tabId}`) as
    { streams?: readonly ExternalValue[] } | undefined;

  assert.strictEqual(savedState?.streams?.length ?? 0, 0);

  const state = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  )) as { streams?: readonly ExternalValue[] };

  assert.strictEqual(state.streams?.length, 0);
});
