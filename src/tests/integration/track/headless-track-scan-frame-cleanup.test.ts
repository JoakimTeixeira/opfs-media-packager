import { test, assert } from "vitest";
import {
  TRACK_ORIGIN,
  type ApiTopic,
  stringField,
  EXT_ID,
  probeTopics,
} from "./__mocks__/headless-track-scan-types.ts";
import {
  harness,
  extSender,
  waitForScanReady,
} from "./__mocks__/headless-track-scan-setup.ts";

test("Tier 1.5 closes a linked-post firstRun frame, opens a clean course frame for sidebar lessons, and aborts cleanly when navigate-course-sidebar fails", async () => {
  harness.reset();
  const sourceTabId = 48;
  const manifestUrl = `${TRACK_ORIGIN}/c/sample-course/sections/1/lessons/10`;
  const linkedEventUrl = `${TRACK_ORIGIN}/c/events/sample-event-1`;
  const linkedMp4Url = "https://assets.example.net/sample-event-1.mp4";
  const sidebar104Url = "https://media.example.net/lesson-104/playlist.m3u8";
  const sidebar901Url = "https://media.example.net/lesson-901/playlist.m3u8";

  const lessons: readonly ApiTopic[] = [
    {
      id: "current-topic",
      url: manifestUrl,
      fileTitle: "1.1 Introdução",
      folderPath: ["(Track) Sample Course", "1. Introdução"],
      navigationIndex: -1,
    },
    {
      id: "btn-0",
      url: manifestUrl,
      fileTitle: "1.3 O que vai ser construido",
      folderPath: ["(Track) Sample Course", "1. Introdução"],
      navigationIndex: 0,
    },
    {
      id: "btn-1",
      url: manifestUrl,
      fileTitle: "1.4 Notas recursos exemplos",
      folderPath: ["(Track) Sample Course", "1. Introdução"],
      navigationIndex: 1,
    },
    {
      id: "btn-2",
      url: manifestUrl,
      fileTitle: "9.1 Introdução",
      folderPath: ["(Track) Sample Course", "9. Modulo Evolutivo"],
      navigationIndex: 2,
    },
    {
      id: "btn-3",
      url: manifestUrl,
      fileTitle: "10.1 Aula Inacessivel",
      folderPath: ["(Track) Sample Course", "10. Pronto para Producao"],
      navigationIndex: 3,
    },
  ];

  harness.tabs.set(sourceTabId, {
    id: sourceTabId,
    url: manifestUrl,
    title: "Sample Course",
  });

  await harness.chromeMock.storage.session.set({
    [`detections:${sourceTabId}`]: {
      pageUrl: manifestUrl,
      streams: [
        {
          key: "https://media.example.net/lesson-101/",
          url: "https://media.example.net/lesson-101/playlist.m3u8",
          host: "media.example.net",
          title: "1.1 Introdução",
          sourceUrl: manifestUrl,
          kind: "master",
          qualityOptions: [
            {
              url: "https://media.example.net/lesson-101/1080p/video.m3u8",
              label: "1080p",
            },
          ],
          subtitles: [
            {
              url: "https://media.example.net/lesson-101/pt.vtt",
              label: "Portuguese",
              language: "Portuguese",
            },
          ],
          detectedAt: Date.now(),
        },
      ],
      subtitles: [],
    },
  });

  harness.setFetchHandler(
    async () =>
      new Response(
        [
          "#EXTM3U",
          "#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080",
          "1080p/video.m3u8",
          "#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720",
          "720p/video.m3u8",
          "#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=854x480",
          "480p/video.m3u8",
        ].join("\n"),
        { status: 200 },
      ),
  );

  const probeState = {
    linkedFrameId: 201,
    trackFrameId: 202,
    openedUrls: [] as string[],
    closedProbeIds: [] as string[],
    probeLessonFrames: [] as number[],
    navigatedSections: [] as string[],
    extractedMaterialFrames: [] as number[],
    collectedDirectFrames: [] as number[],
  };

  harness.setTabMessageHandler(async (tabId, message, options) => {
    if (message.type === "probe-track-topics") {
      probeState.probeLessonFrames.push(options.frameId ?? 0);
      const requestId = stringField(message, "requestId");

      const sender = {
        id: EXT_ID,
        tab: { id: tabId },
        frameId: options.frameId ?? 0,
        url: manifestUrl,
      };

      queueMicrotask(async () => {
        await harness.sendRuntimeMessage(
          {
            type: "track-topics-probe-done",
            requestId,
            unresolvedIndices: probeTopics(message).map(
              (probeItem) => probeItem.topicIndex,
            ),
            unresolvedLinks: { 1: linkedEventUrl },
            unresolvedLinkLists: { 1: [linkedEventUrl] },
          },
          sender,
        );
      });

      return { ok: true };
    }

    if (message.type === "open-hidden-probe-frame") {
      const targetUrl = stringField(message, "url");
      const probeId = stringField(message, "probeId");
      const isLinked = targetUrl === linkedEventUrl;

      const frameId = isLinked
        ? probeState.linkedFrameId
        : probeState.trackFrameId;

      probeState.openedUrls.push(targetUrl);

      queueMicrotask(async () => {
        await harness.sendRuntimeMessage(
          { type: "hidden-probe-frame-ready", probeId },
          { id: EXT_ID, tab: { id: tabId }, frameId, url: targetUrl },
        );

        if (isLinked) {
          await harness.sendRuntimeMessage(
            {
              type: "page-track-stream",
              pageUrl: targetUrl,
              stream: { url: "", mediaUrl: linkedMp4Url, sourceUrl: targetUrl },
            },
            { id: EXT_ID, tab: { id: tabId }, frameId, url: targetUrl },
          );
        }
      });

      return { ok: true };
    }

    if (message.type === "close-hidden-probe-frame") {
      probeState.closedProbeIds.push(stringField(message, "probeId"));

      return { ok: true };
    }

    if (
      message.type === "navigate-track-sidebar" &&
      options.frameId === probeState.trackFrameId
    ) {
      probeState.navigatedSections.push(stringField(message, "topicSection"));
      const navIndex = message.topicIndex;

      if (navIndex === 3) {
        return { ok: false };
      }

      queueMicrotask(() => {
        harness.emitWebRequest({
          tabId,
          frameId: probeState.trackFrameId,
          parentFrameId: 0,
          statusCode: 200,
          url: navIndex === 1 ? sidebar104Url : sidebar901Url,
        });
      });

      return { ok: true };
    }

    if (message.type === "collect-direct-video") {
      probeState.collectedDirectFrames.push(options.frameId ?? -1);

      return { url: "" };
    }

    if (message.type === "extract-topic-documents") {
      probeState.extractedMaterialFrames.push(options.frameId ?? -1);

      if (options.frameId === probeState.linkedFrameId) {
        return {
          documents: {
            markdown: "# Linked Event\n",
            images: [
              {
                kind: "image",
                url: "https://assets.example.net/linked-cover.png",
                filename: "linked-cover.png",
              },
            ],
            pdfs: [],
            diagrams: [],
            slides: [],
          },
        };
      }

      return {
        documents: {
          markdown: "Normal sidebar lesson notes.\n",
          images: [],
          pdfs: [],
          diagrams: [],
          slides: [],
        },
      };
    }

    return { ok: true };
  });

  const started = await harness.sendRuntimeMessage(
    {
      type: "start-track-scan",
      sourceTabId,
      outline: { title: "Sample Course", topics: lessons },
    },
    extSender,
  );

  assert.ok(started?.scanId);
  const scan = await waitForScanReady(started.scanId, 12000);

  assert.ok(scan);
  assert.strictEqual(scan.status, "ready");
  assert.strictEqual(scan.nextTopicIndex, 5);
  assert.deepStrictEqual(probeState.probeLessonFrames, [0]);
  assert.deepStrictEqual(probeState.openedUrls, [linkedEventUrl, manifestUrl]);
  assert.strictEqual(probeState.closedProbeIds.length, 2);

  assert.deepStrictEqual(probeState.navigatedSections, [
    "1. Introdução",
    "9. Modulo Evolutivo",
    "10. Pronto para Producao",
  ]);

  // Failed navigation for lesson 4 (10.1) aborted cleanly without scraping materials/direct video.
  assert.deepStrictEqual(
    probeState.extractedMaterialFrames,
    [0, 201, 202, 202],
  );

  assert.deepStrictEqual(probeState.collectedDirectFrames, []);
  assert.strictEqual(scan.discovered.length, 4);

  const lesson104 = scan.discovered.find((item) => item.topicIndex === 2);
  const lesson901 = scan.discovered.find((item) => item.topicIndex === 3);

  assert.strictEqual(lesson104?.url, sidebar104Url);
  assert.strictEqual(lesson104?.qualityOptions?.length, 3);
  assert.strictEqual(lesson104?.documents?.images.length, 0);
  assert.strictEqual(lesson901?.url, sidebar901Url);
  assert.strictEqual(lesson901?.qualityOptions?.length, 3);
});
