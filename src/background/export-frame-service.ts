import { externalRecord, type ExternalRecord } from "../lib/security/external-values.ts";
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
import { runExportFrameScriptInFrame } from "./export-frame-script-runner.ts";

export const DIAGRAM_FRAME_PREFIX = "opfs-media-packager-diagram-frame:";
export const SLIDES_FRAME_PREFIX = "opfs-media-packager-slides-frame:";

const EXPORT_FRAME_TIMEOUT_MS = 15_000;
const READY_FRAME_CACHE_MAX_AGE_MS = 120_000;
const FRAME_RETRY_DELAY_MS = 350;
const DEFAULT_SLIDE_WIDTH = 1_440;
const DEFAULT_SLIDE_HEIGHT = 810;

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

interface ExportExcalidrawDependencies {
  readonly waitForExportFrame: (
    token: string,
    tabId: number,
    timeoutMs?: number,
  ) => Promise<number | null>;
  readonly runExportFrameScript: <T>(
    tabId: number,
    initialFrameId: number,
    frameToken: string,
    func: () => Promise<T>,
    helperFiles?: readonly string[],
  ) => Promise<unknown>;
  readonly cleanupExportFrame: (frameToken: string) => void;
}

async function exportSlidesToPdf(
  rawUrl: string,
  senderTabId: number | undefined,
  frameToken: string,
  dependencies: ExportExcalidrawDependencies,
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
    const frameId = await dependencies.waitForExportFrame(
      frameToken,
      senderTabId,
      EXPORT_FRAME_TIMEOUT_MS,
    );

    if (frameId === null || !Number.isSafeInteger(frameId) || frameId <= 0) {
      return {
        ok: false,
        error: "Hidden slides frame did not register in time.",
      };
    }

    const rawOutcome = await dependencies.runExportFrameScript(
      senderTabId,
      frameId,
      frameToken,
      runHeadlessSlidesCapture,
      ["dist/slides-capture-page.js"],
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
        width: DEFAULT_SLIDE_WIDTH,
        height: DEFAULT_SLIDE_HEIGHT,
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
    dependencies.cleanupExportFrame(frameToken);
  }
}

async function exportExcalidrawSvg(
  rawUrl: string,
  senderTabId: number | undefined,
  frameToken: string,
  dependencies: ExportExcalidrawDependencies,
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
    const frameId = await dependencies.waitForExportFrame(
      frameToken,
      senderTabId,
      EXPORT_FRAME_TIMEOUT_MS,
    );

    if (frameId === null || !Number.isSafeInteger(frameId) || frameId <= 0) {
      return {
        ok: false,
        error: "Hidden Excalidraw frame did not register in time.",
      };
    }

    const rawOutcome = await dependencies.runExportFrameScript(
      senderTabId,
      frameId,
      frameToken,
      runExcalidrawSvgExport,
    );

    const outcome = externalRecord(rawOutcome);
    const svg = outcome ? svgFromExportOutcome(outcome) : null;

    if (svg) {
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
    dependencies.cleanupExportFrame(frameToken);
  }
}

function pauseMs(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function svgFromExportOutcome(outcome: ExternalRecord): string | null {
  if (
    outcome.ok !== true ||
    typeof outcome.svg !== "string" ||
    !outcome.svg.includes("<svg") ||
    !outcome.svg.includes("</svg>")
  ) {
    return null;
  }

  return outcome.svg;
}

export function createExportFrameService(extensionOrigin: string) {
  const readyExportFrames = new Map<string, ReadyExportFrame>();
  const pendingExportFrames = new Map<string, PendingExportFrame>();

  function waitForExportFrame(
    token: string,
    tabId: number,
    timeoutMs = EXPORT_FRAME_TIMEOUT_MS,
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
    const cutoff = Date.now() - READY_FRAME_CACHE_MAX_AGE_MS;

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

    const reject = (): false => {
      sendResponse({ ok: false });

      return false;
    };

    if (sender.id !== chrome.runtime.id || !validTabId(sender.tab?.id)) {
      return reject();
    }

    if (
      typeof sender.tab.url !== "string" ||
      !sender.tab.url.startsWith(extensionOrigin)
    ) {
      return reject();
    }

    if (
      typeof sender.frameId !== "number" ||
      !Number.isSafeInteger(sender.frameId) ||
      sender.frameId <= 0
    ) {
      return reject();
    }

    if (!allowedUrl(sender.url || "")) {
      return reject();
    }

    if (typeof token !== "string" || !token.startsWith(tokenPrefix)) {
      return reject();
    }

    recordReadyExportFrame(token, sender.tab.id, sender.frameId);
    sendResponse({ ok: true });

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
    helperFiles: readonly string[] = [],
  ): Promise<unknown> {
    const firstRun = await runExportFrameScriptInFrame(
      tabId,
      initialFrameId,
      func,
      helperFiles,
    );

    if (firstRun?.[0]?.result !== undefined && firstRun?.[0]?.result !== null) {
      return firstRun[0].result;
    }

    await pauseMs(FRAME_RETRY_DELAY_MS);

    const retryFrameId =
      readyExportFrames.get(frameToken)?.frameId ?? initialFrameId;

    const secondRun = await runExportFrameScriptInFrame(
      tabId,
      retryFrameId,
      func,
      helperFiles,
    );

    return secondRun?.[0]?.result;
  }

  return Object.freeze({
    handleExportFrameReady,
    exportExcalidrawSvg: (rawUrl: string, senderTabId?: number, frameToken = "") =>
      exportExcalidrawSvg(rawUrl, senderTabId, frameToken, {
        waitForExportFrame,
        runExportFrameScript,
        cleanupExportFrame,
      }),
    exportSlidesToPdf: (rawUrl: string, senderTabId?: number, frameToken = "") =>
      exportSlidesToPdf(rawUrl, senderTabId, frameToken, {
        waitForExportFrame,
        runExportFrameScript,
        cleanupExportFrame,
      }),
  });
}
