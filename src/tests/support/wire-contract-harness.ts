import { expect, vi } from "vitest";
import {
  CompressionStream as NodeCompressionStream,
  DecompressionStream as NodeDecompressionStream,
} from "node:stream/web";
import {
  createAsyncExportHandler,
  errorMessage,
} from "../../background/background-helpers.ts";
import {
  createExportFrameService,
  DIAGRAM_FRAME_PREFIX,
  SLIDES_FRAME_PREFIX,
} from "../../background/export-frame-service.ts";
import { createFrameDocumentMessageHandlers } from "../../background/frame-document-message-handlers.ts";
import { createTrackDownloadMessageHandlers } from "../../background/track-download-message-handlers.ts";
import { mergeTrackDownloadPreferences } from "../../background/track-download-preference-update.ts";
import { installWindowBridge } from "../../content/window-bridge.ts";
import { isExcalidrawUrl } from "../../lib/materials/topic-assets.ts";
import { safeMediaUrl } from "../../lib/security/security.ts";
import {
  installMessageListenerTracker,
  setHappyDomUrl,
  stubPostMessageBridge,
} from "./page-bridge-harness.ts";

export { installMessageListenerTracker, setHappyDomUrl, stubPostMessageBridge };

export function installWebCompressionStreams(): void {
  vi.stubGlobal("CompressionStream", NodeCompressionStream);
  vi.stubGlobal("DecompressionStream", NodeDecompressionStream);
}

export function installTrackedWindowBridge(
  sendMessage: (message: Record<string, unknown>) => void,
): void {
  installWindowBridge({
    pendingMediaFetches: new Set(),
    pendingTrackProbes: new Map(),
    isCurrentPageMessage: (message) => message.pageUrl === location.href,
    isObjectRecord: (value): value is Record<string, unknown> =>
      typeof value === "object" && value !== null,
    isTrackOutlinePayload: (value): value is never =>
      typeof value === "object" && value !== null && "topics" in value,
    publishTrackOutline: vi.fn(),
    sendMessage,
  });
}

export async function deflateJsonEnvelope(payload: unknown): Promise<string> {
  const inputBytes = new TextEncoder().encode(JSON.stringify(payload));

  const stream = new Blob([inputBytes])
    .stream()
    .pipeThrough(
      new NodeCompressionStream("deflate") as unknown as TransformStream<
        Uint8Array,
        Uint8Array
      >,
    );

  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());

  const binary = Array.from(compressed, (byte) =>
    String.fromCodePoint(byte),
  ).join("");

  return JSON.stringify({ content: btoa(binary) });
}

export function buildFakeJpegBytes(
  marker: 0xc0 | 0xc2,
  width: number,
  height: number,
): Uint8Array {
  return Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x04,
    0x4a,
    0x46,
    0xff,
    marker,
    0x00,
    0x11,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x03,
    0x01,
    0x22,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01,
    0xff,
    0xd9,
  ]);
}

export function bytesToDataUrl(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCodePoint(byte)).join(
    "",
  );

  return `data:image/jpeg;base64,${btoa(binary)}`;
}

export function assertValidPdfXrefTable(
  pdfBytes: Uint8Array,
  pdfText: string,
  objectCount: number,
): void {
  const startxrefMatch = /startxref\n(\d+)\n%%EOF\n$/.exec(pdfText);

  expect(startxrefMatch).not.toBeNull();
  const xrefOffset = Number(startxrefMatch?.[1]);
  const xrefLines = pdfText.slice(xrefOffset).split("\n");

  expect(xrefLines[0]).toBe("xref");
  expect(xrefLines[1]).toBe(`0 ${objectCount + 1}`);

  for (const objectId of Array.from(
    { length: objectCount },
    (_, index) => index + 1,
  )) {
    const entryMatch = /^(\d{10}) 00000 n $/.exec(xrefLines[2 + objectId]);

    expect(entryMatch).not.toBeNull();
    const offset = Number(entryMatch?.[1]);
    const prefix = `${objectId} 0 obj\n`;

    expect(
      new TextDecoder("latin1").decode(
        pdfBytes.subarray(offset, offset + prefix.length),
      ),
    ).toBe(prefix);
  }
}

export function setupSlidesExportWireHarness(
  captureOutcome: Record<string, unknown>,
) {
  const extensionId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const extensionOrigin = `chrome-extension://${extensionId}/`;
  const tabId = 9;
  const exportFrameService = createExportFrameService(extensionOrigin);

  const frameDocumentHandlers = createFrameDocumentMessageHandlers({
    hiddenFrameProbes: new Map(),
    hiddenFrameKey: (targetTabId, frameId) => `${targetTabId}:${frameId}`,
    recordPageSubtitles: vi.fn(async () => undefined),
    pendingHiddenFrameReady: new Map(),
    originOfUrl: (rawUrl) => new URL(rawUrl).origin,
    handleExportFrameReady: exportFrameService.handleExportFrameReady,
    diagramFramePrefix: DIAGRAM_FRAME_PREFIX,
    slidesFramePrefix: SLIDES_FRAME_PREFIX,
    enqueueDetection: (task) => task(),
    synchronizePageState: vi.fn(async () => ({
      pageUrl: "",
      streams: [],
      subtitles: [],
    })),
    setState: vi.fn(async () => undefined),
  });

  const trackDownloadHandlers = createTrackDownloadMessageHandlers({
    handleOpenTrackDownload: () => false,
    handleAsyncExport: createAsyncExportHandler(errorMessage),
    exportExcalidrawSvg: exportFrameService.exportExcalidrawSvg,
    exportSlidesToPdf: exportFrameService.exportSlidesToPdf,
    mergeTrackDownloadPreferences,
  });

  const executeScript = vi.fn(async (injection: { readonly func?: unknown }) =>
    injection.func ? [{ result: captureOutcome }] : [],
  );

  const sendMessage = vi.fn(
    (message: Record<string, unknown>) =>
      new Promise((resolve) => {
        const handler = trackDownloadHandlers[String(message.type)];

        if (!handler) {
          resolve({ ok: false });

          return;
        }

        handler(
          message,
          {
            id: extensionId,
            tab: { id: tabId, url: extensionOrigin },
          } as chrome.runtime.MessageSender,
          (response) => resolve(response),
        );
      }),
  );

  vi.stubGlobal("chrome", {
    runtime: { id: extensionId, sendMessage },
    scripting: { executeScript },
  });

  vi.spyOn(document.body, "append").mockImplementation((...nodes) => {
    const frame = nodes[0];

    if (!(frame instanceof HTMLIFrameElement)) {
      return;
    }

    const readyType = frame.name.startsWith(DIAGRAM_FRAME_PREFIX)
      ? "diagram-frame-ready"
      : "slides-frame-ready";

    const readyAllowed =
      readyType === "diagram-frame-ready"
        ? isExcalidrawUrl(frame.src)
        : Boolean(safeMediaUrl(frame.src));

    expect(readyAllowed).toBe(true);

    frameDocumentHandlers[readyType](
      { token: frame.name },
      {
        id: extensionId,
        frameId: 5,
        url: frame.src,
        tab: { id: tabId, url: extensionOrigin },
      } as chrome.runtime.MessageSender,
      vi.fn(),
    );

    queueMicrotask(() => frame.dispatchEvent(new Event("load")));
  });

  return { executeScript, sendMessage };
}
