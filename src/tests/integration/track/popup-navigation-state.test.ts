import { assert, test, vi } from "vitest";
import { EXT_ID, TRACK_ORIGIN } from "./__mocks__/headless-track-scan-types.ts";
import { extSender, harness } from "./__mocks__/headless-track-scan-setup.ts";

test("keeps a detected video when the same navigation reports loading again", async () => {
  harness.reset();
  const tabId = 96;
  const previousUrl = `${TRACK_ORIGIN}/previous`;
  const pageUrl = `${TRACK_ORIGIN}/current`;
  const manifestUrl = "https://media.example.net/current/master.m3u8";

  harness.tabs.set(tabId, { id: tabId, url: previousUrl, title: "Previous" });
  await harness.emitTabUpdated(tabId, { url: pageUrl, status: "loading" });

  await vi.waitFor(() => {
    const state = harness.sessionStore.get(`detections:${tabId}`) as
      { pageUrl: string } | undefined;

    assert.equal(state?.pageUrl, pageUrl);
  });

  await harness.chromeMock.storage.session.set({
    [`detections:${tabId}`]: {
      pageUrl,
      streams: [{ url: manifestUrl, qualityOptions: [], subtitles: [] }],
      subtitles: [],
    },
  });

  await harness.emitTabUpdated(tabId, { status: "loading" });
  await new Promise<void>((resolve) => setTimeout(resolve, 20));

  const state = harness.sessionStore.get(`detections:${tabId}`) as {
    streams: readonly { url: string }[];
  };

  assert.deepEqual(
    state.streams.map(({ url }) => url),
    [manifestUrl],
  );

  await harness.emitTabUpdated(tabId, { status: "complete" });
  await harness.emitTabUpdated(tabId, { status: "loading" });

  await vi.waitFor(() => {
    const reloaded = harness.sessionStore.get(`detections:${tabId}`) as {
      streams: readonly unknown[];
    };

    assert.deepEqual(reloaded.streams, []);
  });
});

test("should keep the current track and video when a previous topic's popup refresh finishes late", async () => {
  harness.reset();
  const tabId = 92;
  const previousUrl = `${TRACK_ORIGIN}/c/track-one/sections/1/lessons/1`;
  const currentUrl = `${TRACK_ORIGIN}/c/track-two/sections/1/lessons/2`;
  const previousHeading = { finish: (_heading: { title: string }) => {} };

  const pendingHeading = new Promise<{ title: string }>((resolve) => {
    previousHeading.finish = resolve;
  });

  const storedTopic = (pageUrl: string, title: string, number: number) => ({
    pageUrl,
    streams: [
      {
        key: `media-${number}`,
        url: `https://media.example.net/${number}/master.m3u8`,
        host: "media.example.net",
        title,
        sourceUrl: pageUrl,
        kind: "master",
        qualityOptions: [
          {
            label: "720p",
            url: `https://media.example.net/${number}/720p.m3u8`,
          },
        ],
        subtitles: [],
      },
    ],
    subtitles: [],
  });

  harness.tabs.set(tabId, {
    id: tabId,
    url: previousUrl,
    title: "Previous Track",
  });

  await harness.chromeMock.storage.session.set({
    [`detections:${tabId}`]: storedTopic(previousUrl, "Previous Track", 1),
  });

  harness.setTabMessageHandler(async (_tabId, message) => {
    if (message.type !== "get-page-heading") {
      return {};
    }

    return pendingHeading;
  });

  const previousRefresh = harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  );

  await vi.waitFor(() => {
    assert.ok(
      harness.calls.tabMessages.some(
        ({ message }) => message.type === "get-page-heading",
      ),
    );
  });

  await harness.emitTabUpdated(tabId, { url: currentUrl });

  await harness.sendRuntimeMessage(
    {
      type: "track-outline",
      pageUrl: currentUrl,
      outline: {
        title: "Current Track",
        topics: [{ id: "2", url: currentUrl, fileTitle: "1.1 Current Topic" }],
      },
    },
    { id: EXT_ID, tab: { id: tabId }, frameId: 0, url: previousUrl },
  );

  const currentState = storedTopic(currentUrl, "1.1 Current Topic", 2);

  await harness.chromeMock.storage.session.set({
    [`detections:${tabId}`]: currentState,
  });

  previousHeading.finish({ title: "Previous Topic" });
  await previousRefresh;

  harness.setTabMessageHandler(async () => ({}));

  const detections = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  )) as {
    streams: readonly { url: string; title: string }[];
    trackOutline?: { title: string };
  };

  assert.deepEqual(
    detections.streams.map(({ url, title }) => ({ url, title })),
    [{ url: currentState.streams[0].url, title: "1.1 Current Topic" }],
  );

  assert.equal(detections.trackOutline?.title, "Current Track");
});

test("should withhold stored companion documents whose heading belongs to a different topic", async () => {
  harness.reset();
  const tabId = 93;
  const pageUrl = `${TRACK_ORIGIN}/c/sample-track/sections/1/lessons/2`;

  harness.tabs.set(tabId, {
    id: tabId,
    url: pageUrl,
    title: "Garden Planning",
  });

  harness.setTabMessageHandler(async (_tabId, message) =>
    message.type === "get-page-heading" ? { title: "Garden Planning" } : {},
  );

  await harness.chromeMock.storage.session.set({
    [`detections:${tabId}`]: {
      pageUrl,
      streams: [],
      subtitles: [],
      documents: {
        markdown: "# Circuit Design\n\nExample notes.\n",
        images: [],
        pdfs: [],
        diagrams: [],
        slides: [],
      },
    },
  });

  const detections = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  )) as { pageTitle?: string; documents?: unknown };

  assert.equal(detections?.pageTitle, "Garden Planning");
  assert.equal(detections?.documents, undefined);
});

test("should keep both videos when the first detection waits for the Topic heading", async () => {
  harness.reset();
  const tabId = 94;
  const pageUrl = `${TRACK_ORIGIN}/c/sample-track/sections/1/lessons/1`;
  const firstManifest = "https://media.example.net/overview/playlist.m3u8";
  const secondManifest = "https://media.example.net/practice/playlist.m3u8";

  const delayedHeading = {
    requested: false,
    finish: (_heading: { title: string }) => {},
  };

  const pendingHeading = new Promise<{ title: string }>((resolve) => {
    delayedHeading.finish = resolve;
  });

  harness.tabs.set(tabId, { id: tabId, url: pageUrl, title: "Sample Topic" });

  harness.setFetchHandler(
    async () =>
      new Response(
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\n720p.m3u8\n",
      ),
  );

  harness.setTabMessageHandler(async (_tabId, message) => {
    if (message.type !== "get-page-heading") {
      return {};
    }

    if (delayedHeading.requested) {
      return { title: "Sample Topic" };
    }

    delayedHeading.requested = true;

    return pendingHeading;
  });

  function detect(url: string): void {
    harness.emitWebRequest({
      tabId,
      frameId: 0,
      parentFrameId: -1,
      statusCode: 200,
      url,
    });
  }

  function detectedUrls(): string[] {
    const snapshot = harness.sessionStore.get(`detections:${tabId}`) as
      { streams: readonly { url: string }[] } | undefined;

    return snapshot?.streams.map(({ url }) => url).sort() ?? [];
  }

  detect(firstManifest);
  await vi.waitFor(() => assert.isTrue(delayedHeading.requested));

  try {
    detect(secondManifest);
    await vi.waitFor(() => assert.deepEqual(detectedUrls(), [secondManifest]));
  } finally {
    delayedHeading.finish({ title: "Sample Topic" });
  }

  await vi.waitFor(() => assert.include(detectedUrls(), firstManifest));
  assert.deepEqual(detectedUrls(), [firstManifest, secondManifest]);
});

test("should clear streams on reload, ignore pre-reload manifest saves, and deduplicate Vimeo-style playlists", async () => {
  harness.reset();
  const tabId = 95;
  const pageUrl = `${TRACK_ORIGIN}/c/vimeo-track/sections/1/lessons/1`;
  const asset = "c27b825d-0139-4d11-8a24-7de8da6f9cb9";
  const inFlightAsset = "d38c936e-1240-4e22-9b35-8ef9eb70acd0";

  const staleManifest = `https://vod-adaptive.example.net/exp=1~hmac=old/${inFlightAsset}/psid=old/v2/playlist/av/primary/playlist.m3u8`;

  const freshMaster = `https://vod-adaptive.example.net/exp=2~hmac=new/${asset}/psid=new/v2/playlist/av/primary/playlist.m3u8`;

  const freshSub = `https://vod-adaptive.example.net/exp=2~hmac=new/${asset}/psid=new/v2/playlist/av/329835020/playlist.m3u8`;

  const delayedHeading = {
    requested: false,
    finish: (_heading: { title: string }) => {},
  };

  const pendingHeading = new Promise<{ title: string }>((resolve) => {
    delayedHeading.finish = resolve;
  });

  harness.tabs.set(tabId, { id: tabId, url: pageUrl, title: "Vimeo Topic" });

  harness.setFetchHandler(async (url) =>
    url.includes("/av/primary/")
      ? new Response(
          "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080\n1080p.m3u8\n",
        )
      : new Response("#EXTM3U\n#EXT-X-TARGETDURATION:4\nseg.ts\n"),
  );

  harness.setTabMessageHandler(async (_tabId, message) => {
    if (message.type !== "get-page-heading") {
      return {};
    }

    if (!delayedHeading.requested) {
      delayedHeading.requested = true;

      return pendingHeading;
    }

    return { title: "1.1 Vimeo Topic" };
  });

  await harness.chromeMock.storage.session.set({
    [`detections:${tabId}`]: {
      pageUrl,
      streams: [
        {
          key: "old-key",
          url: freshMaster,
          host: "vod-adaptive.example.net",
          title: "Stale Topic",
          sourceUrl: pageUrl,
          kind: "master",
          qualityOptions: [{ label: "1080p", url: freshMaster }],
          subtitles: [],
        },
      ],
      subtitles: [],
    },
    [`track-outline:${tabId}`]: {
      title: "Vimeo Track",
      topics: [{ id: "1", url: pageUrl, fileTitle: "1.1 Vimeo Topic" }],
    },
  });

  const emitManifest = (url: string): void => {
    harness.emitWebRequest({
      tabId,
      frameId: 0,
      parentFrameId: -1,
      statusCode: 200,
      url,
    });
  };

  emitManifest(staleManifest);
  await vi.waitFor(() => assert.isTrue(delayedHeading.requested));

  await harness.emitTabUpdated(tabId, { status: "loading" });

  await vi.waitFor(() => {
    assert.equal(harness.sessionStore.get(`track-outline:${tabId}`), undefined);

    assert.deepEqual(
      (
        harness.sessionStore.get(`detections:${tabId}`) as {
          streams: readonly unknown[];
        }
      ).streams,
      [],
    );
  });

  delayedHeading.finish({ title: "Stale Heading" });
  await new Promise<void>((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(
    (
      harness.sessionStore.get(`detections:${tabId}`) as {
        streams: readonly unknown[];
      }
    ).streams,
    [],
  );

  emitManifest(freshMaster);
  emitManifest(freshSub);

  await vi.waitFor(() => {
    const stored = harness.sessionStore.get(`detections:${tabId}`) as
      { streams: readonly { kind: string }[] } | undefined;

    assert.equal(stored?.streams.length, 1);
    assert.equal(stored?.streams[0]?.kind, "master");
  });
});
