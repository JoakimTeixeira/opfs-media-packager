import { test, assert } from "vitest";
import { harness, extSender } from "./__mocks__/headless-track-scan-setup.ts";

test("list-detections upgrades a fallback tab title to the main-frame topic heading once mounted", async () => {
  harness.reset();
  const tabId = 88;

  const pageUrl =
    "https://training.example/c/ai-workshop-recording/sections/9102/lessons/34105";

  const manifestUrl = "https://media.example.net/topic-2-3/hls/playlist.m3u8";

  harness.tabs.set(tabId, {
    id: tabId,
    url: pageUrl,
    title: "AI Workshop Recording | Academy",
  });

  harness.setFetchHandler(async (input) => {
    if (String(input) === manifestUrl) {
      return new Response(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720\n720p/video.m3u8\n",
        { status: 200 },
      );
    }

    return new Response("Not found", { status: 404 });
  });

  const headingPhase = { mounted: false };
  const requestedFrameIds: number[] = [];

  harness.setTabMessageHandler(async (_id, message, options) => {
    if (message.type === "get-page-heading") {
      if (typeof options.frameId === "number") {
        requestedFrameIds.push(options.frameId);
      }

      if (!headingPhase.mounted) {
        throw new Error("Content script heading not mounted yet");
      }

      return { title: "Subagent, Multi Agent and Agent Teams" };
    }

    return {};
  });

  // Initial HLS manifest request completes before DOM heading mounts.
  harness.emitWebRequest({
    tabId,
    frameId: 0,
    parentFrameId: -1,
    statusCode: 200,
    url: manifestUrl,
  });

  await new Promise<void>((resolve) => setTimeout(resolve, 60));

  const initialList = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  )) as {
    readonly streams?: readonly { readonly title: string }[];
  };

  assert.strictEqual(initialList?.streams?.[0]?.title, "AI Workshop Recording");

  // Once the SPA mounts the main heading, list-detections upgrades the stored stream title.
  headingPhase.mounted = true;

  const upgradedList = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  )) as {
    readonly streams?: readonly { readonly title: string }[];
  };

  assert.strictEqual(
    upgradedList?.streams?.[0]?.title,
    "Subagent, Multi Agent and Agent Teams",
  );

  // Subsequent list-detections persists the upgraded title even without further DOM queries.
  const persisted = (await harness.chromeMock.storage.session.get(
    `detections:${tabId}`,
  )) as Record<
    string,
    { readonly streams?: readonly { readonly title: string }[] } | undefined
  >;

  assert.strictEqual(
    persisted[`detections:${tabId}`]?.streams?.[0]?.title,
    "Subagent, Multi Agent and Agent Teams",
  );

  assert.ok(requestedFrameIds.every((frameId) => frameId === 0));
  assert.ok(requestedFrameIds.length >= 2);
});
