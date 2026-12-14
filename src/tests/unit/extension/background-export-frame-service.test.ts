import {
  createExportFrameService,
  DIAGRAM_FRAME_PREFIX,
} from "../../../background/export-frame-service.ts";
import type { ExternalRecord } from "../../../lib/security/external-values.ts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const extensionOrigin = "chrome-extension://extension-id/";

beforeEach(() => {
  vi.stubGlobal("chrome", {
    runtime: { id: "extension-id" },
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
