import { test, assert } from "vitest";
import {
  type MessageSender,
  EXT_ID,
  stringField,
  probeTopics,
} from "./__mocks__/headless-track-scan-types.ts";
import {
  harness,
  makeApiTopics,
  extSender,
  waitForScanReady,
} from "./__mocks__/headless-track-scan-setup.ts";

test("Injects page-course-probe.js via chrome.scripting when Tier 1 reports probe-not-ready", async () => {
  harness.reset();
  const sourceTabId = 11;
  const lessons = makeApiTopics(3);

  harness.tabs.set(sourceTabId, {
    id: sourceTabId,
    url: lessons[0].url,
    title: "Playlist",
  });

  harness.setFetchHandler(
    async () =>
      new Response(
        '#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,LANGUAGE="pt-BR",NAME="Portuguese",URI="pt.vtt"\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720\n720p/video.m3u8\n',
        { status: 200 },
      ),
  );

  const probeState = { attempts: 0 };

  harness.setTabMessageHandler(async (tabId, message) => {
    if (message.type !== "probe-track-topics") {
      return { ok: true };
    }

    probeState.attempts += 1;

    if (probeState.attempts === 1) {
      return { ok: false, reason: "probe-not-ready" };
    }

    queueMicrotask(async () => {
      const sender: MessageSender = {
        id: EXT_ID,
        tab: { id: tabId },
        frameId: 0,
        url: lessons[0].url,
      };

      const requestId = stringField(message, "requestId");

      for (const item of probeTopics(message)) {
        await harness.sendRuntimeMessage(
          {
            type: "track-topic-probed",
            requestId,
            topicIndex: item.topicIndex,
            stream: {
              mediaUrl: `https://media.example.net/retry-${item.topicIndex}/playlist.m3u8`,
              subtitles: [],
            },
          },
          sender,
        );
      }

      await harness.sendRuntimeMessage(
        {
          type: "track-topics-probe-done",
          requestId,
          unresolvedIndices: [],
          unresolvedLinks: {},
        },
        sender,
      );
    });

    return { ok: true };
  });

  const started = await harness.sendRuntimeMessage(
    {
      type: "start-track-scan",
      sourceTabId,
      outline: { title: "Inject Test", topics: lessons },
    },
    extSender,
  );

  assert.ok(started?.scanId);
  const scan = await waitForScanReady(started.scanId);

  assert.ok(scan);
  assert.strictEqual(scan.status, "ready");
  assert.strictEqual(scan.discovered.length, 3);
  assert.strictEqual(harness.calls.scriptingExecuted.length, 1);

  assert.deepStrictEqual(harness.calls.scriptingExecuted[0], {
    target: { tabId: sourceTabId },
    files: ["dist/page-track-probe.js"],
    world: "MAIN",
  });

  assert.strictEqual(harness.calls.windowsCreated.length, 0);
  assert.strictEqual(harness.calls.tabsCreated.length, 1);
});
