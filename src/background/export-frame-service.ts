import {
  externalRecord,
  type ExternalRecord,
  type ExternalValue,
  type ThrownValue,
} from "../lib/security/external-values.ts";
import {
  jpegDimensions,
  buildPdfFromJpegPages,
  type PdfJpegPage,
} from "../lib/materials/pdf-builder.ts";
import type { RuntimeMessageResponse } from "./types.ts";
import { bytesFromBase64, base64FromBytes } from "../background-media.ts";
import { isExcalidrawUrl } from "../lib/materials/topic-assets.ts";
import { safeMediaUrl, validTabId } from "../lib/security/security.ts";
import { runExcalidrawSvgExport } from "./excalidraw-capture.ts";
import { runHeadlessSlidesCapture } from "./slides-capture.ts";

export const DIAGRAM_FRAME_PREFIX = "opfs-media-packager-diagram-frame:";
export const SLIDES_FRAME_PREFIX = "opfs-media-packager-slides-frame:";

interface PendingExportFrame {
  readonly tabId: number;
  readonly timer: ReturnType<typeof setTimeout>;
  readonly resolve: (frameId: number | null) => void;
}

interface ReadyExportFrame {
  readonly tabId: number;
  readonly frameId: number;
  readonly recordedAt: number;
}

function pauseMs(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

function errorText(error: ThrownValue, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function createExportFrameService(extensionOrigin: string) {
  const readyExportFrames = new Map<string, ReadyExportFrame>();
  const pendingExportFrames = new Map<string, PendingExportFrame>();

  function waitForExportFrame(
    token: string,
    tabId: number,
    timeoutMs = 15000,
  ): Promise<number | null> {
    const ready = readyExportFrames.get(token);

    if (ready?.tabId === tabId) {
      return Promise.resolve(ready.frameId);
    }

    return new Promise((resolve) => {
      const state = { settled: false };

      const settle = (frameId: number | null): void => {
        if (state.settled) {
          return;
        }

        state.settled = true;
        clearTimeout(timer);
        pendingExportFrames.delete(token);
        resolve(frameId);
      };

      const timer = setTimeout(() => settle(null), timeoutMs);

      pendingExportFrames.set(token, { tabId, timer, resolve: settle });
    });
  }

  function recordReadyExportFrame(
    token: string,
    tabId: number,
    frameId: number,
  ): void {
    const cutoff = Date.now() - 120000;

    for (const [key, entry] of readyExportFrames.entries()) {
      if (entry.recordedAt < cutoff) {
        readyExportFrames.delete(key);
      }
    }

    readyExportFrames.set(token, { tabId, frameId, recordedAt: Date.now() });
    const pending = pendingExportFrames.get(token);

    if (pending?.tabId === tabId) {
      pending.resolve(frameId);
    }
  }

  function handleExportFrameReady(
    message: ExternalRecord,
    sender: chrome.runtime.MessageSender,
    sendResponse: RuntimeMessageResponse,
    tokenPrefix: string,
    allowedUrl: (rawUrl: string) => boolean,
  ): false {
    const token = message.token;

    if (
      sender.id === chrome.runtime.id &&
      validTabId(sender.tab?.id) &&
      typeof sender.tab?.url === "string" &&
      sender.tab.url.startsWith(extensionOrigin) &&
      typeof sender.frameId === "number" &&
      Number.isSafeInteger(sender.frameId) &&
      sender.frameId > 0 &&
      allowedUrl(sender.url || "") &&
      typeof token === "string" &&
      token.startsWith(tokenPrefix)
    ) {
      recordReadyExportFrame(token, sender.tab.id, sender.frameId);
      sendResponse({ ok: true });

      return false;
    }

    sendResponse({ ok: false });

    return false;
  }

  function cleanupExportFrame(frameToken: string): void {
    const pending = pendingExportFrames.get(frameToken);

    if (pending) {
      clearTimeout(pending.timer);
      pendingExportFrames.delete(frameToken);
    }

    readyExportFrames.delete(frameToken);
  }

  async function runExportFrameScript<T>(
    tabId: number,
    initialFrameId: number,
    frameToken: string,
    func: () => Promise<T>,
  ): Promise<ExternalValue> {
    const firstRun = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [initialFrameId] },
      world: "MAIN",
      func,
    });

    if (firstRun?.[0]?.result !== undefined && firstRun?.[0]?.result !== null) {
      return firstRun[0].result;
    }

    await pauseMs(350);

    const retryFrameId =
      readyExportFrames.get(frameToken)?.frameId ?? initialFrameId;

    const secondRun = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [retryFrameId] },
      world: "MAIN",
      func,
    });

    return secondRun?.[0]?.result;
  }

  async function exportExcalidrawSvg(
    rawUrl: string,
    senderTabId?: number,
    frameToken = "",
  ): Promise<
    | { readonly ok: true; readonly svg: string }
    | { readonly ok: false; readonly error: string }
  > {
    const safeUrl = safeMediaUrl(rawUrl);

    if (!safeUrl || !isExcalidrawUrl(safeUrl)) {
      return { ok: false, error: "Invalid Excalidraw diagram URL." };
    }

    if (
      !validTabId(senderTabId) ||
      !frameToken.startsWith(DIAGRAM_FRAME_PREFIX)
    ) {
      return { ok: false, error: "Could not locate hidden Excalidraw frame." };
    }

    try {
      const frameId = await waitForExportFrame(frameToken, senderTabId, 15000);

      if (frameId === null || !Number.isSafeInteger(frameId) || frameId <= 0) {
        return {
          ok: false,
          error: "Hidden Excalidraw frame did not register in time.",
        };
      }

      const rawOutcome = await runExportFrameScript(
        senderTabId,
        frameId,
        frameToken,
        runExcalidrawSvgExport,
      );

      const outcome = externalRecord(rawOutcome);
      const svg = typeof outcome?.svg === "string" ? outcome.svg : "";

      if (
        outcome?.ok === true &&
        svg.includes("<svg") &&
        svg.includes("</svg>")
      ) {
        return { ok: true, svg };
      }

      const reason =
        typeof outcome?.error === "string" && outcome.error
          ? outcome.error
          : "Excalidraw SVG export produced invalid output.";

      return { ok: false, error: reason };
    } catch (error) {
      return {
        ok: false,
        error: errorText(error, "Could not export Excalidraw diagram."),
      };
    } finally {
      cleanupExportFrame(frameToken);
    }
  }

  async function exportSlidesToPdf(
    rawUrl: string,
    senderTabId?: number,
    frameToken = "",
  ): Promise<
    | {
        readonly ok: true;
        readonly pdfBase64: string;
        readonly pageCount: number;
      }
    | { readonly ok: false; readonly error: string }
  > {
    const safeUrl = safeMediaUrl(rawUrl);

    if (!safeUrl) {
      return { ok: false, error: "Invalid slides URL." };
    }

    if (
      !validTabId(senderTabId) ||
      !frameToken.startsWith(SLIDES_FRAME_PREFIX)
    ) {
      return { ok: false, error: "Could not locate hidden slides frame." };
    }

    try {
      const frameId = await waitForExportFrame(frameToken, senderTabId, 15000);

      if (frameId === null || !Number.isSafeInteger(frameId) || frameId <= 0) {
        return {
          ok: false,
          error: "Hidden slides frame did not register in time.",
        };
      }

      const rawOutcome = await runExportFrameScript(
        senderTabId,
        frameId,
        frameToken,
        runHeadlessSlidesCapture,
      );

      const outcome = externalRecord(rawOutcome);

      const rawFrames = Array.isArray(outcome?.frames)
        ? outcome.frames.filter(
            (item): item is string =>
              typeof item === "string" && item.startsWith("data:image/"),
          )
        : [];

      if (outcome?.ok !== true || !rawFrames.length) {
        const reason =
          typeof outcome?.error === "string" && outcome.error
            ? outcome.error
            : "Headless slide capture produced no frames.";

        return { ok: false, error: reason };
      }

      const pages: PdfJpegPage[] = rawFrames.map((dataUrl) => {
        const base64 = dataUrl.replace(/^data:image\/jpe?g;base64,/i, "");
        const bytes = bytesFromBase64(base64);

        const dimensions = jpegDimensions(bytes) || {
          width: 1440,
          height: 810,
        };

        return Object.freeze({
          bytes,
          width: dimensions.width,
          height: dimensions.height,
        });
      });

      return {
        ok: true,
        pdfBase64: base64FromBytes(buildPdfFromJpegPages(pages)),
        pageCount: pages.length,
      };
    } catch (error) {
      return {
        ok: false,
        error: errorText(error, "Could not export slides to PDF."),
      };
    } finally {
      cleanupExportFrame(frameToken);
    }
  }

  return Object.freeze({
    handleExportFrameReady,
    exportExcalidrawSvg,
    exportSlidesToPdf,
  });
}
