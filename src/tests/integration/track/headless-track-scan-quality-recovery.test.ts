import type { ExternalValue } from "../../../lib/security/external-values.ts";
import { test, assert } from "vitest";
import {
  TRACK_ORIGIN,
  stringField,
  EXT_ID,
  type MessageSender,
  type DiscoveredQualityOption,
} from "./__mocks__/headless-track-scan-types.ts";
import { harness, extSender } from "./__mocks__/headless-track-scan-setup.ts";

test("list-detections recovers empty quality options via course page fallback and course-outline never downgrades 21 lessons to 2", async () => {
  harness.reset();
  const tabId = 44;
  const topicUrl = `${TRACK_ORIGIN}/c/ai/sections/98/lessons/3727`;
  const manifestUrl = "https://cdn.example.net/asset-44/hls/playlist.m3u8";

  harness.tabs.set(tabId, {
    id: tabId,
    url: topicUrl,
    title: "IA First Dev",
  });

  // Seed a stream whose initial inspection failed and left 0 quality options.
  await harness.chromeMock.storage.session.set({
    [`detections:${tabId}`]: {
      pageUrl: topicUrl,
      streams: [
        {
          key: "https://cdn.example.net/asset-44/hls/",
          url: manifestUrl,
          host: "cdn.example.net",
          title: "Introdução ao Curso de Exemplo",
          sourceUrl: topicUrl,
          kind: "media",
          qualityOptions: [],
          subtitles: [],
          detectedAt: Date.now(),
        },
      ],
      subtitles: [],
    },
  });

  // Service worker fetches fail (e.g. strict CDN rejecting extension origin), so page fallback must succeed.
  harness.setFetchHandler(
    async () => new Response("Forbidden", { status: 403 }),
  );

  harness.setTabMessageHandler(async (id, message) => {
    if (message.type === "fetch-media-from-page") {
      queueMicrotask(async () => {
        await harness.sendRuntimeMessage(
          {
            type: "page-media-result",
            requestId: stringField(message, "requestId"),
            response: {
              status: 200,
              body: [
                "#EXTM3U",
                "#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080",
                "1080p/video.m3u8",
                "#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720",
                "720p/video.m3u8",
                "#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=854x480",
                "480p/video.m3u8",
              ].join("\n"),
            },
          },
          { id: EXT_ID, tab: { id }, frameId: 0, url: topicUrl },
        );
      });

      return { ok: true };
    }

    return { ok: true };
  });

  const pageSender: MessageSender = {
    id: EXT_ID,
    tab: { id: tabId },
    frameId: 0,
    url: topicUrl,
  };

  // Publish full 21-topic outline, then attempt to overwrite with a partial 2-topic outline on the same URL.
  await harness.sendRuntimeMessage(
    {
      type: "track-outline",
      outline: {
        title: "IA First Dev",
        topics: Array.from({ length: 21 }, (_, sidebarIndex) => ({
          id: `sidebar-${sidebarIndex}`,
          url: topicUrl,
          fileTitle: `1.${sidebarIndex + 1} Topic ${sidebarIndex + 1}`,
          folderPath: ["1. IA First Dev", "1. Module"],
          navigationIndex: sidebarIndex === 0 ? -1 : sidebarIndex - 1,
        })),
      },
    },
    pageSender,
  );

  await harness.sendRuntimeMessage(
    {
      type: "track-outline",
      outline: {
        title: "IA First Dev",
        topics: Array.from({ length: 2 }, (_, strayIndex) => ({
          id: `stray-${strayIndex}`,
          url: `${TRACK_ORIGIN}/c/ai/sections/98/lessons/${strayIndex + 1}`,
          fileTitle: `1.${strayIndex + 1} Stray ${strayIndex + 1}`,
          folderPath: ["1. IA First Dev", "1. Section"],
        })),
      },
    },
    pageSender,
  );

  const listed = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  )) as {
    readonly streams?: readonly {
      readonly kind: string;
      readonly qualityOptions: readonly DiscoveredQualityOption[];
    }[];
    readonly trackOutline?: { readonly topics: readonly ExternalValue[] };
  };

  assert.strictEqual(listed?.trackOutline?.topics?.length, 21);
  assert.strictEqual(listed?.streams?.[0]?.kind, "master");

  assert.deepStrictEqual(
    listed?.streams?.[0]?.qualityOptions.map((option) => option.label),
    ["1080p (1920×1080)", "720p (1280×720)", "480p (854×480)"],
  );
});
