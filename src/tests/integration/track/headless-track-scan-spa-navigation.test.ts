import type { ExternalValue } from "../../../lib/security/external-values.ts";
import { test, assert } from "vitest";
import {
  type MessageSender,
  EXT_ID,
  TRACK_ORIGIN,
} from "./__mocks__/headless-track-scan-types.ts";
import {
  harness,
  makeApiTopics,
} from "./__mocks__/headless-track-scan-setup.ts";

test("syncs badge immediately on SPA navigation, injects page-track-probe, and avoids outline races", async () => {
  harness.reset();
  const tabId = 41;
  const firstUrl = `${TRACK_ORIGIN}/c/course-alpha/sections/10/lessons/1001`;
  const secondUrl = `${TRACK_ORIGIN}/c/course-beta`;
  const feedUrl = `${TRACK_ORIGIN}/feed`;

  harness.tabs.set(tabId, { id: tabId, url: firstUrl, title: "Alpha Lesson" });

  harness.setFetchHandler(
    async () =>
      new Response(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\n720p/video.m3u8\n",
        { status: 200 },
      ),
  );

  harness.emitWebRequest({
    tabId,
    frameId: 0,
    parentFrameId: -1,
    statusCode: 200,
    url: "https://cdn.example/alpha/master.m3u8",
  });

  await new Promise<void>((resolve) => setTimeout(resolve, 40));

  assert.strictEqual(harness.calls.badgeTexts.at(-1)?.text, "1");

  harness.calls.badgeTexts.length = 0;
  harness.calls.scriptingExecuted.length = 0;
  harness.calls.tabMessages.length = 0;

  await harness.emitTabUpdated(tabId, { url: secondUrl });
  await new Promise<void>((resolve) => setTimeout(resolve, 25));

  assert.strictEqual(harness.calls.badgeTexts.at(-1)?.text, "");

  assert.strictEqual(
    harness.calls.scriptingExecuted.some(
      (call) =>
        call.target.tabId === tabId &&
        call.files?.includes("dist/page-track-probe.js"),
    ),
    true,
  );

  assert.strictEqual(
    harness.calls.tabMessages.some(
      (entry) =>
        entry.tabId === tabId && entry.message.type === "collect-track-outline",
    ),
    true,
  );

  const thirdUrl = `${TRACK_ORIGIN}/c/course-gamma`;
  const lessons = makeApiTopics(2);

  harness.tabs.set(tabId, { id: tabId, url: thirdUrl, title: "Gamma Course" });

  const lagSender: MessageSender = {
    id: EXT_ID,
    tab: { id: tabId },
    frameId: 0,
    url: feedUrl,
  };

  const outlineSender: MessageSender = {
    id: EXT_ID,
    tab: { id: tabId },
    frameId: 0,
    url: thirdUrl,
  };

  const [locationResponse, outlineResponse] = await Promise.all([
    harness.sendRuntimeMessage(
      { type: "page-location", url: thirdUrl },
      lagSender,
    ),
    harness.sendRuntimeMessage(
      {
        type: "track-outline",
        outline: { title: "Gamma Course", topics: lessons },
      },
      outlineSender,
    ),
  ]);

  assert.strictEqual(locationResponse?.ok, true);
  assert.strictEqual(outlineResponse?.ok, true);

  const storedOutline = harness.sessionStore.get(`track-outline:${tabId}`) as {
    readonly title?: string;
    readonly topics?: readonly ExternalValue[];
  };

  assert.strictEqual(storedOutline?.title, "Gamma Course");
  assert.strictEqual(storedOutline?.topics?.length, 2);

  await harness.emitTabUpdated(tabId, { url: feedUrl });
  await new Promise<void>((resolve) => setTimeout(resolve, 25));

  assert.strictEqual(harness.sessionStore.has(`track-outline:${tabId}`), false);
  assert.strictEqual(harness.calls.badgeTexts.at(-1)?.text, "");
});
