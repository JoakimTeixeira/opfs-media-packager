import { test, assert } from "vitest";
import {
  TRACK_ORIGIN,
  type ApiTopic,
  stringField,
  probeTopics,
  EXT_ID,
} from "./__mocks__/headless-track-scan-types.ts";
import {
  harness,
  extSender,
  waitForScanReady,
} from "./__mocks__/headless-track-scan-setup.ts";

test("Tier 1.5 ignores stale collect-direct-video matching previousStreamKey after sidebar navigation", async () => {
  harness.reset();
  const sourceTabId = 49;
  const manifestUrl = `${TRACK_ORIGIN}/c/sample-course/sections/2/lessons/20`;
  const directVideoUrl = "https://assets.example.net/direct-lesson-21.mp4";

  const lessons: readonly ApiTopic[] = [
    {
      id: "btn-0",
      url: manifestUrl,
      fileTitle: "2.1 Aula Direta",
      folderPath: ["(Track) Sample Course", "2. Modulos"],
      navigationIndex: 0,
    },
    {
      id: "btn-1",
      url: manifestUrl,
      fileTitle: "2.2 Aula Somente Nota",
      folderPath: ["(Track) Sample Course", "2. Modulos"],
      navigationIndex: 1,
    },
  ];

  harness.tabs.set(sourceTabId, {
    id: sourceTabId,
    url: manifestUrl,
    title: "Sample Course",
  });

  harness.setTabMessageHandler(async (tabId, message, options) => {
    if (message.type === "probe-track-topics") {
      const requestId = stringField(message, "requestId");

      queueMicrotask(async () => {
        await harness.sendRuntimeMessage(
          {
            type: "track-topics-probe-done",
            requestId,
            unresolvedIndices: probeTopics(message).map(
              (probeItem) => probeItem.topicIndex,
            ),
            unresolvedLinks: {},
          },
          {
            id: EXT_ID,
            tab: { id: tabId },
            frameId: options.frameId ?? 0,
            url: manifestUrl,
          },
        );
      });

      return { ok: true };
    }

    if (message.type === "open-hidden-probe-frame") {
      const probeId = stringField(message, "probeId");

      queueMicrotask(async () => {
        await harness.sendRuntimeMessage(
          { type: "hidden-probe-frame-ready", probeId },
          { id: EXT_ID, tab: { id: tabId }, frameId: 211, url: manifestUrl },
        );
      });

      return { ok: true };
    }

    if (message.type === "navigate-track-sidebar" && options.frameId === 211) {
      if (message.topicIndex === 0) {
        queueMicrotask(async () => {
          await harness.sendRuntimeMessage(
            {
              type: "page-track-stream",
              pageUrl: manifestUrl,
              stream: {
                url: "",
                mediaUrl: directVideoUrl,
                sourceUrl: manifestUrl,
              },
            },
            { id: EXT_ID, tab: { id: tabId }, frameId: 211, url: manifestUrl },
          );
        });
      }

      return { ok: true };
    }

    if (message.type === "collect-direct-video" && options.frameId === 211) {
      return { url: directVideoUrl };
    }

    if (message.type === "extract-topic-documents" && options.frameId === 211) {
      return {
        documents: {
          markdown: "# Nota da aula\n",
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
      outline: { title: "Enterprise", topics: lessons },
    },
    extSender,
  );

  assert.ok(started?.scanId);
  const scan = await waitForScanReady(started.scanId, 12000);

  assert.ok(scan);
  assert.strictEqual(scan.status, "ready");
  assert.strictEqual(scan.discovered.length, 2);

  const first = scan.discovered.find((item) => item.topicIndex === 0);
  const second = scan.discovered.find((item) => item.topicIndex === 1);

  assert.strictEqual(first?.url, directVideoUrl);
  assert.strictEqual(second?.url, "");
  assert.strictEqual(second?.qualityOptions?.length, 0);
  assert.strictEqual(second?.documents?.markdown, "# Nota da aula\n");
});
