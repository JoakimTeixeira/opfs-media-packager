import type { ExternalValue } from "../../../lib/security/external-values.ts";
import { test, assert } from "vitest";
import { harness, extSender } from "./__mocks__/headless-track-scan-setup.ts";
import {
  canonicalDocumentUrlKey,
  prefixedDocumentFilename,
} from "../../../lib/materials/topic-assets.ts";
import { annotateMarkdownWithDownloadedArtifacts } from "../../../lib/materials/topic-markdown-artifacts.ts";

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

test("list-detections preserves the 1.1 outline prefix so companion diagrams annotate as 1.1 Diagramas mostrados na aula.svg", async () => {
  harness.reset();
  const tabId = 89;

  const pageUrl =
    "https://training.example/c/ai-workshop-recording/sections/9101/lessons/34101";

  const manifestUrl = "https://media.example.net/topic-1-1/hls/playlist.m3u8";
  const diagramUrl = "https://app.excalidraw.com/l/room/sample-board";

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

  harness.setTabMessageHandler(async (_id, message) => {
    if (message.type === "get-page-heading") {
      return { title: "Spec Driven Architecture" };
    }

    return {};
  });

  await harness.chromeMock.storage.session.set({
    [`track-outline:${tabId}`]: {
      title: "AI Workshop Recording",
      topics: [
        {
          id: "34101",
          url: pageUrl,
          fileTitle: "1.1 Spec Driven Architecture",
          folderPath: ["(Workshop) AI Workshop Recording", "1. Foundations"],
        },
        {
          id: "34102",
          url: "https://training.example/c/ai-workshop-recording/sections/9101/lessons/34102",
          fileTitle: "1.2 Second Topic",
          folderPath: ["(Workshop) AI Workshop Recording", "1. Foundations"],
        },
      ],
    },
  });

  harness.emitWebRequest({
    tabId,
    frameId: 0,
    parentFrameId: -1,
    statusCode: 200,
    url: manifestUrl,
  });

  await new Promise<void>((resolve) => setTimeout(resolve, 60));

  const listed = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  )) as {
    readonly streams?: readonly { readonly title: string }[];
  };

  const detectedTitle = listed?.streams?.[0]?.title ?? "";

  assert.strictEqual(detectedTitle, "1.1 Spec Driven Architecture");

  const diagramFilename = prefixedDocumentFilename(
    detectedTitle,
    "Diagramas mostrados na aula",
    "svg",
  );

  assert.strictEqual(diagramFilename, "1.1 Diagramas mostrados na aula.svg");

  const annotatedMarkdown = annotateMarkdownWithDownloadedArtifacts(
    `Veja [Diagramas mostrados na aula](${diagramUrl}).`,
    [
      {
        kind: "diagram",
        url: diagramUrl,
        filename: diagramFilename,
      },
    ],
    canonicalDocumentUrlKey,
  );

  assert.strictEqual(
    annotatedMarkdown,
    `Veja [Diagramas mostrados na aula](${diagramUrl}) — Baixado como \`1.1 Diagramas mostrados na aula.svg\`.\n`,
  );
});

test("list-detections overrides opaque single-stream titles from the outline and discards mismatched Markdown headings", async () => {
  harness.reset();
  const tabId = 90;

  const pageUrl =
    "https://training.example/c/ai-workshop-recording/sections/9102/lessons/34105";

  harness.tabs.set(tabId, {
    id: tabId,
    url: pageUrl,
    title: "AI Workshop Recording | Academy",
  });

  harness.setTabMessageHandler(async (_id, message) => {
    if (message.type === "get-page-heading") {
      return { title: "Fluxos Subagent, Multi Agent e times de Agentes" };
    }

    if (message.type === "extract-topic-documents") {
      return {
        documents: {
          markdown:
            "# Context Engineering and MCP Rules\n\nStale companion notes from topic 1.1.",
          images: [],
          pdfs: [],
          diagrams: [],
          slides: [],
        },
      };
    }

    return {};
  });

  await harness.chromeMock.storage.session.set({
    [`track-outline:${tabId}`]: {
      title: "AI Workshop Recording",
      topics: [
        {
          id: "34105",
          url: pageUrl,
          fileTitle: "2.3 Fluxos Subagent, Multi Agent e times de Agentes",
          folderPath: ["(Workshop) AI Workshop Recording", "2. Advanced"],
        },
      ],
    },
    [`detections:${tabId}`]: {
      pageUrl,
      streams: [
        {
          key: "https://media.example.net/topic-2-3/",
          url: "https://media.example.net/topic-2-3/playlist.m3u8",
          host: "media.example.net",
          title: "raw_export_session_23_final.mp4",
          sourceUrl: pageUrl,
          kind: "master",
          qualityOptions: [
            {
              url: "https://media.example.net/topic-2-3/720p/video.m3u8",
              label: "720p",
            },
          ],
          subtitles: [],
          detectedAt: Date.now(),
        },
      ],
      subtitles: [],
    },
  });

  const response = (await harness.sendRuntimeMessage(
    { type: "list-detections", tabId },
    extSender,
  )) as {
    readonly pageTitle?: string;
    readonly streams?: readonly { readonly title: string }[];
    readonly documents?: ExternalValue;
  };

  assert.strictEqual(
    response?.streams?.[0]?.title,
    "2.3 Fluxos Subagent, Multi Agent e times de Agentes",
  );

  assert.strictEqual(
    response?.pageTitle,
    "2.3 Fluxos Subagent, Multi Agent e times de Agentes",
  );

  assert.strictEqual(response?.documents, undefined);
});
