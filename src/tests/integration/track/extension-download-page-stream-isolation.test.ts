import { expect, test } from "vitest";
import { harness } from "./__mocks__/headless-track-scan-setup.ts";
import { EXT_ORIGIN } from "./__mocks__/headless-track-scan-types.ts";

test("should clear and ignore source streams while a Track download page is open", async () => {
  harness.reset();
  const extensionPageUrl = `${EXT_ORIGIN}src/index.html?track=fixture-track`;
  const storedStateKey = "detections:100";

  harness.tabs.set(100, {
    id: 100,
    url: "https://training.example/course/lesson",
    title: "Lesson",
  });

  await harness.chromeMock.storage.session.set({
    [storedStateKey]: {
      pageUrl: "https://training.example/course/lesson",
      streams: [
        { key: "old-stream", url: "https://cdn.example/old/playlist.m3u8" },
      ],
      subtitles: [],
    },
    "track-outline:100": { title: "Fixture track", topics: [] },
  });

  await harness.emitTabUpdated(100, { url: extensionPageUrl });
  await new Promise<void>((resolve) => setTimeout(resolve, 20));

  expect(harness.sessionStore.get(storedStateKey)).toEqual({
    pageUrl: extensionPageUrl,
    streams: [],
    subtitles: [],
  });

  expect(harness.sessionStore.has("track-outline:100")).toBe(false);

  harness.emitWebRequest({
    tabId: 100,
    frameId: 0,
    parentFrameId: -1,
    statusCode: 200,
    url: "https://cdn.example/topic/playlist.m3u8",
  });

  await new Promise<void>((resolve) => setTimeout(resolve, 20));

  expect(harness.sessionStore.get(storedStateKey)).toEqual({
    pageUrl: extensionPageUrl,
    streams: [],
    subtitles: [],
  });

  expect(harness.calls.fetchCalls).toEqual([]);
});
