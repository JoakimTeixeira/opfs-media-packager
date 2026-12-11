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

test("Tier 1.5 rejects stale stream keys and companion markdown leaked from earlier topics (1.1 into 2.3)", async () => {
  harness.reset();
  const sourceTabId = 71;
  const overviewUrl = `${TRACK_ORIGIN}/c/ai-workshop-recording`;

  const topic11Markdown =
    "Topic 1.1 engineering specification notes, MCP architecture rules, and slides PDF.";

  const topic22Markdown =
    "Topic 2.2 legacy codebase exploration workflow with dedicated subagents.";

  const topic23Markdown =
    "Topic 2.3 multi-agent orchestration references, diagram link, and team handoffs.";

  const topics: readonly ApiTopic[] = [
    {
      id: "34101",
      url: `${overviewUrl}/sections/9101/lessons/34101`,
      fileTitle: "1.1 Spec Driven Architecture and MCP Rules",
      folderPath: ["(Workshop) AI Architecture", "1. Core Foundations"],
    },
    {
      id: "34102",
      url: `${overviewUrl}/sections/9101/lessons/34102`,
      fileTitle: "1.2 New Software Delivery Workflow",
      folderPath: ["(Workshop) AI Architecture", "1. Core Foundations"],
    },
    {
      id: "34103",
      url: `${overviewUrl}/sections/9102/lessons/34103`,
      fileTitle: "2.1 Frontend Workflows and Bonus Skills",
      folderPath: ["(Workshop) AI Architecture", "2. Advanced Flows"],
    },
    {
      id: "34104",
      url: `${overviewUrl}/sections/9102/lessons/34104`,
      fileTitle: "2.2 Legacy Codebase Exploration",
      folderPath: ["(Workshop) AI Architecture", "2. Advanced Flows"],
    },
    {
      id: "34105",
      url: `${overviewUrl}/sections/9102/lessons/34105`,
      fileTitle: "2.3 Subagent, Multi Agent and Agent Teams",
      folderPath: ["(Workshop) AI Architecture", "2. Advanced Flows"],
    },
  ];

  const streamByTopicIndex: Readonly<Record<number, string>> = {
    0: "https://media.example.net/topic-1-1/playlist.m3u8",
    1: "https://media.example.net/topic-1-2/playlist.m3u8",
    2: "https://media.example.net/topic-2-1/playlist.m3u8",
    3: "https://media.example.net/topic-2-2/playlist.m3u8",
    4: "https://media.example.net/topic-2-3/playlist.m3u8",
  };

  const markdownByTopicIndex: Readonly<Record<number, string>> = {
    0: topic11Markdown,
    1: "Topic 1.2 structured software delivery workflow notes.",
    2: "Topic 2.1 frontend component patterns and agent skills.",
    3: topic22Markdown,
    4: topic23Markdown,
  };

  harness.tabs.set(sourceTabId, {
    id: sourceTabId,
    url: overviewUrl,
    title: "AI Architecture Workshop",
  });

  harness.setFetchHandler(async () => {
    return new Response(
      "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720\n720p/video.m3u8\n",
      { status: 200 },
    );
  });

  const nextFrame = { value: 300 };

  harness.setTabMessageHandler(async (tabId, message, options) => {
    if (message.type === "probe-track-topics") {
      const batch = probeTopics(message);
      const staleIndices: number[] = [];

      queueMicrotask(async () => {
        for (const probeTopic of batch) {
          if (probeTopic.topicIndex === 4) {
            staleIndices.push(probeTopic.topicIndex);
            continue;
          }

          await harness.sendRuntimeMessage(
            {
              type: "track-topic-probed",
              requestId: stringField(message, "requestId"),
              topicIndex: probeTopic.topicIndex,
              stream: {
                url: streamByTopicIndex[probeTopic.topicIndex],
                sourceUrl: probeTopic.url,
                documents: {
                  markdown: markdownByTopicIndex[probeTopic.topicIndex],
                  images: [],
                  pdfs: [],
                  diagrams: [],
                  slides: [],
                },
              },
            },
            {
              id: EXT_ID,
              tab: { id: tabId },
              frameId: options.frameId ?? 0,
              url: overviewUrl,
            },
          );
        }

        await harness.sendRuntimeMessage(
          {
            type: "track-topics-probe-done",
            requestId: stringField(message, "requestId"),
            unresolvedIndices: staleIndices,
            unresolvedLinks: {},
          },
          {
            id: EXT_ID,
            tab: { id: tabId },
            frameId: options.frameId ?? 0,
            url: overviewUrl,
          },
        );
      });

      return { ok: true };
    }

    if (message.type === "open-hidden-probe-frame") {
      const targetUrl = stringField(message, "url");
      const probeId = stringField(message, "probeId");
      const frameId = nextFrame.value++;

      queueMicrotask(async () => {
        await harness.sendRuntimeMessage(
          { type: "hidden-probe-frame-ready", probeId },
          { id: EXT_ID, tab: { id: tabId }, frameId, url: targetUrl },
        );

        // Simulate a stale HLS request from topic 1.1 arriving before 2.3's real stream.
        harness.emitWebRequest({
          tabId,
          frameId,
          parentFrameId: 0,
          statusCode: 200,
          url: streamByTopicIndex[0],
        });

        setTimeout(() => {
          harness.emitWebRequest({
            tabId,
            frameId,
            parentFrameId: 0,
            statusCode: 200,
            url: streamByTopicIndex[4],
          });
        }, 25);
      });

      return { ok: true };
    }

    if (message.type === "extract-topic-documents" && options.frameId) {
      // First hidden-frame attempt still returns stale DOM from 1.1 unless guarded.
      return {
        documents: {
          markdown: topic11Markdown,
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
      outline: { title: "AI Architecture Workshop", topics },
    },
    extSender,
  );

  assert.ok(started?.scanId);
  const scan = await waitForScanReady(started.scanId, 6000);

  assert.ok(scan);
  assert.strictEqual(scan.status, "ready");
  assert.strictEqual(scan.discovered.length, 5);

  const ordered = [...scan.discovered].sort(
    (left, right) => left.topicIndex - right.topicIndex,
  );

  assert.deepStrictEqual(
    ordered.map((entry) => entry.topicIndex),
    [0, 1, 2, 3, 4],
  );

  assert.strictEqual(
    ordered[4].title,
    "2.3 Subagent Multi Agent and Agent Teams",
  );

  assert.strictEqual(ordered[4].url, streamByTopicIndex[4]);
  assert.notStrictEqual(ordered[4].url, streamByTopicIndex[0]);
  assert.strictEqual(ordered[4].documents, undefined);

  const uniqueStreamUrls = new Set(ordered.map((entry) => entry.url));

  assert.strictEqual(uniqueStreamUrls.size, 5);
});
