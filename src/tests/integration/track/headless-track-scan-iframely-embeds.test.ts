import { test, assert } from "vitest";
import { harness, extSender } from "./__mocks__/headless-track-scan-setup.ts";
import { TRACK_ORIGIN, EXT_ID } from "./__mocks__/headless-track-scan-types.ts";

test("should unwrap Iframely Vimeo share wrappers into direct embed streams and fall back cleanly to the share page", async () => {
  harness.reset();
  const sourceTabId = 88;
  const pageUrl = `${TRACK_ORIGIN}/c/wrapped-track/sections/710/lessons/2101`;

  const shareUrl =
    "https://vimeo.com/share/7e6826d4-4fc6-4d46-9f46-8ce56403e5ba";

  const wrappedEmbedUrl = `https://iframely.net/api/iframe?url=${encodeURIComponent(shareUrl)}&key=sample-key`;
  const directPlayerUrl = "https://player.vimeo.com/video/900009001?h=cafe1234";

  harness.tabs.set(sourceTabId, {
    id: sourceTabId,
    url: pageUrl,
    title: "Wrapped Track",
  });

  const playerConfigHtml = `<!doctype html><html><script>
    window.playerConfig = {
      "video": { "title": "Wrapped Immersion Video" },
      "request": {
        "files": {
          "hls": {
            "default_cdn": "akfire",
            "cdns": {
              "akfire": { "url": "https://cdn.example.net/wrapped/master.m3u8" }
            }
          }
        },
        "text_tracks": []
      }
    };
  </script></html>`;

  const masterM3u8 = [
    "#EXTM3U",
    "#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080",
    "https://cdn.example.net/wrapped/1080p.m3u8",
  ].join("\n");

  const mode = { iframelyOk: true };

  harness.setFetchHandler(async (url) => {
    if (url.startsWith("https://iframely.net/api/iframe")) {
      if (!mode.iframelyOk) {
        return new Response("Bad Gateway", { status: 502 });
      }

      return new Response(
        `<html><body><iframe src="${directPlayerUrl}"></iframe></body></html>`,
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }

    if (url.startsWith("https://vimeo.com/share/")) {
      return new Response(
        `<html><head><meta name="embed_url" content="${directPlayerUrl}" /></head><body>{"embed_url":"${directPlayerUrl}"}</body></html>`,
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }

    if (url.startsWith("https://player.vimeo.com/video/900009001")) {
      return new Response(playerConfigHtml, {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    }

    if (url === "https://cdn.example.net/wrapped/master.m3u8") {
      return new Response(masterM3u8, {
        status: 200,
        headers: { "content-type": "application/vnd.apple.mpegurl" },
      });
    }

    return new Response("Not found", { status: 404 });
  });

  const pageSender = {
    id: EXT_ID,
    tab: { id: sourceTabId },
    frameId: 0,
    url: pageUrl,
  };

  const primaryResult = await harness.sendRuntimeMessage(
    {
      type: "page-track-stream",
      pageUrl,
      stream: {
        url: "",
        mediaUrl: "",
        embedUrl: wrappedEmbedUrl,
        sourceUrl: pageUrl,
      },
    },
    pageSender,
  );

  assert.strictEqual(primaryResult?.ok, true);

  const primaryDetections = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId: sourceTabId },
    extSender,
  )) as {
    readonly streams?: readonly {
      readonly title: string;
      readonly url: string;
    }[];
  };

  assert.strictEqual(
    primaryDetections.streams?.[0]?.url,
    "https://cdn.example.net/wrapped/master.m3u8",
  );

  assert.strictEqual(
    primaryDetections.streams?.[0]?.title,
    "Wrapped Immersion Video",
  );

  // When Iframely returns 502, background falls back directly to the Vimeo share page.
  harness.reset();
  mode.iframelyOk = false;

  harness.tabs.set(sourceTabId, {
    id: sourceTabId,
    url: pageUrl,
    title: "Wrapped Track",
  });

  await harness.sendRuntimeMessage(
    {
      type: "page-track-stream",
      pageUrl,
      stream: {
        url: "",
        mediaUrl: "",
        embedUrl: wrappedEmbedUrl,
        sourceUrl: pageUrl,
      },
    },
    pageSender,
  );

  const fallbackDetections = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId: sourceTabId },
    extSender,
  )) as { readonly streams?: readonly { readonly url: string }[] };

  assert.strictEqual(
    fallbackDetections.streams?.[0]?.url,
    "https://cdn.example.net/wrapped/master.m3u8",
  );
});
