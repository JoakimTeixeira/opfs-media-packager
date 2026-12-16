import {
  createExportFrameService,
  DIAGRAM_FRAME_PREFIX,
  SLIDES_FRAME_PREFIX,
} from "../../../background/export-frame-service.ts";
import { runExportFrameScriptInFrame } from "../../../background/export-frame-script-runner.ts";
import type { ExternalRecord } from "../../../lib/security/external-values.ts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const extensionOrigin = "chrome-extension://extension-id/";
const executeScript = vi.fn();

beforeEach(() => {
  executeScript.mockReset();

  vi.stubGlobal("chrome", {
    runtime: { id: "extension-id" },
    scripting: { executeScript },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function sendDiagramFrameReady(
  pageUrl: string,
  message: ExternalRecord = { token: `${DIAGRAM_FRAME_PREFIX}request` },
) {
  const service = createExportFrameService(extensionOrigin);
  const sendResponse = vi.fn();

  service.handleExportFrameReady(
    message,
    {
      id: "extension-id",
      tab: { id: 8, url: extensionOrigin },
      frameId: 2,
      url: pageUrl,
    } as chrome.runtime.MessageSender,
    sendResponse,
    DIAGRAM_FRAME_PREFIX,
    (url) => url.startsWith("https://excalidraw.com/"),
  );

  return sendResponse;
}

test("should validate a hidden export frame using the sender page URL", () => {
  expect(
    sendDiagramFrameReady("https://excalidraw.com/s/scene"),
  ).toHaveBeenCalledWith({ ok: true });
});

test("should reject a hidden export frame from an unrelated sender URL", () => {
  expect(
    sendDiagramFrameReady("https://media.example/video"),
  ).toHaveBeenCalledWith({ ok: false });
});

test("should inject a page helper before running a serialized frame function", async () => {
  const frameTarget = { tabId: 8, frameIds: [2] };
  const helperFiles = ["dist/slides-capture-page.js"];
  const frameFunction = (): Promise<string> => Promise.resolve("ready");

  executeScript.mockResolvedValue([{ result: "ready" }]);

  await expect(
    runExportFrameScriptInFrame(8, 2, frameFunction, helperFiles),
  ).resolves.toEqual([{ result: "ready" }]);

  expect(executeScript).toHaveBeenNthCalledWith(1, {
    target: frameTarget,
    world: "MAIN",
    files: helperFiles,
  });

  expect(executeScript).toHaveBeenNthCalledWith(2, {
    target: frameTarget,
    world: "MAIN",
    func: frameFunction,
  });
});

test("should retry slide capture when navigation drops the injected helper", async () => {
  const service = createExportFrameService(extensionOrigin);
  const frameToken = `${SLIDES_FRAME_PREFIX}request`;
  const sendResponse = vi.fn();

  service.handleExportFrameReady(
    { token: frameToken },
    {
      id: "extension-id",
      tab: { id: 8, url: extensionOrigin },
      frameId: 2,
      url: "https://slides.example.test/course",
    } as chrome.runtime.MessageSender,
    sendResponse,
    SLIDES_FRAME_PREFIX,
    (url) => url.startsWith("https://slides.example.test/"),
  );

  executeScript
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ result: null }])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      { result: { ok: true, frames: ["data:image/jpeg;base64,AA=="] } },
    ]);

  await expect(
    service.exportSlidesToPdf(
      "https://slides.example.test/course",
      8,
      frameToken,
    ),
  ).resolves.toMatchObject({ ok: true, pageCount: 1 });

  expect(executeScript).toHaveBeenCalledTimes(4);
});
