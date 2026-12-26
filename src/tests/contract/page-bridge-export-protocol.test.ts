// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DIAGRAM_FRAME_PREFIX,
  SLIDES_FRAME_PREFIX,
} from "../../background/export-frame-service.ts";
import {
  createBridgeProtocolHarness,
  createSampleJpegDataUrl,
} from "../support/page-bridge-harness.ts";
import {
  TEST_EXTENSION_ID,
  TEST_EXTENSION_ORIGIN,
} from "../support/runtime-router-harness.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("page bridge export frame readiness and outcome contract", () => {
  it("enforces diagram-frame-ready and slides-frame-ready tokens, frameId > 0, extension tab origin, and URL allowlists", async () => {
    const harness = createBridgeProtocolHarness({
      tabId: 20,
      frameId: 7,
      tabUrl: `${TEST_EXTENSION_ORIGIN}src/index.html`,
    });

    const rejectedDiagramCases: readonly {
      readonly message: Record<string, unknown>;
      readonly sender: Partial<chrome.runtime.MessageSender>;
    }[] = [
      {
        message: {
          type: "diagram-frame-ready",
          token: `${DIAGRAM_FRAME_PREFIX}1`,
        },
        sender: {
          frameId: 0,
          url: "https://excalidraw.com/#json=1,2",
          tab: {
            id: 20,
            url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
          } as chrome.tabs.Tab,
        },
      },
      {
        message: {
          type: "diagram-frame-ready",
          token: `${DIAGRAM_FRAME_PREFIX}1`,
        },
        sender: {
          frameId: 7,
          url: "https://excalidraw.com/#json=1,2",
          tab: {
            id: 20,
            url: "https://training.example/courses/1",
          } as chrome.tabs.Tab,
        },
      },
      {
        message: {
          type: "diagram-frame-ready",
          token: `${DIAGRAM_FRAME_PREFIX}1`,
        },
        sender: {
          frameId: 7,
          url: "https://notexcalidraw.com/#json=1,2",
          tab: {
            id: 20,
            url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
          } as chrome.tabs.Tab,
        },
      },
      {
        message: {
          type: "diagram-frame-ready",
          token: "wrong-prefix:1",
        },
        sender: {
          frameId: 7,
          url: "https://excalidraw.com/#json=1,2",
          tab: {
            id: 20,
            url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
          } as chrome.tabs.Tab,
        },
      },
      {
        message: {
          type: "diagram-frame-ready",
          token: `${DIAGRAM_FRAME_PREFIX}1`,
        },
        sender: {
          id: "wrong-extension",
          frameId: 7,
          url: "https://excalidraw.com/#json=1,2",
          tab: {
            id: 20,
            url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
          } as chrome.tabs.Tab,
        },
      },
    ];

    for (const testCase of rejectedDiagramCases) {
      const response = await harness.dispatchToBackground(
        testCase.message,
        testCase.sender,
      );

      expect(response).toEqual({ ok: false });
    }

    const acceptedDiagram = await harness.dispatchToBackground(
      { type: "diagram-frame-ready", token: `${DIAGRAM_FRAME_PREFIX}ready` },
      {
        id: TEST_EXTENSION_ID,
        frameId: 7,
        url: "https://excalidraw.com/#json=1,2",
        tab: {
          id: 20,
          url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
        } as chrome.tabs.Tab,
      },
    );

    expect(acceptedDiagram).toEqual({ ok: true });

    const rejectedSlidesLocal = await harness.dispatchToBackground(
      { type: "slides-frame-ready", token: `${SLIDES_FRAME_PREFIX}1` },
      {
        id: TEST_EXTENSION_ID,
        frameId: 8,
        url: "http://127.0.0.1/slides",
        tab: {
          id: 20,
          url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
        } as chrome.tabs.Tab,
      },
    );

    expect(rejectedSlidesLocal).toEqual({ ok: false });

    const acceptedSlides = await harness.dispatchToBackground(
      { type: "slides-frame-ready", token: `${SLIDES_FRAME_PREFIX}ready` },
      {
        id: TEST_EXTENSION_ID,
        frameId: 8,
        url: "https://slides.example/deck/1",
        tab: {
          id: 20,
          url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
        } as chrome.tabs.Tab,
      },
    );

    expect(acceptedSlides).toEqual({ ok: true });
  });

  it("enforces export-diagram-svg validation and sharedDrawingReady #json= gate", async () => {
    const harness = createBridgeProtocolHarness({
      tabId: 21,
      frameId: 9,
      tabUrl: `${TEST_EXTENSION_ORIGIN}src/index.html`,
    });

    const invalidUrlOutcome = await harness.dispatchToBackground(
      {
        type: "export-diagram-svg",
        url: "https://notexcalidraw.com/board",
        frameToken: `${DIAGRAM_FRAME_PREFIX}bad`,
      },
      { frameId: 0, url: `${TEST_EXTENSION_ORIGIN}src/index.html` },
    );

    expect(invalidUrlOutcome).toEqual({
      ok: false,
      error: "Invalid Excalidraw diagram URL.",
    });

    const notReadyToken = `${DIAGRAM_FRAME_PREFIX}shared-timeout`;

    await harness.dispatchToBackground(
      { type: "diagram-frame-ready", token: notReadyToken },
      {
        frameId: 9,
        url: "https://excalidraw.com/#json=111,key",
        tab: {
          id: 21,
          url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
        } as chrome.tabs.Tab,
      },
    );

    harness.executeScript.mockResolvedValueOnce([{ result: false }]);

    const notReadyOutcome = await harness.dispatchToBackground(
      {
        type: "export-diagram-svg",
        url: "https://excalidraw.com/#json=111,key",
        frameToken: notReadyToken,
      },
      { frameId: 0, url: `${TEST_EXTENSION_ORIGIN}src/index.html` },
    );

    expect(notReadyOutcome).toEqual({
      ok: false,
      error: "Shared Excalidraw drawing did not finish loading.",
    });

    expect(harness.executeScript).toHaveBeenCalledTimes(1);

    const readyToken = `${DIAGRAM_FRAME_PREFIX}shared-ok`;

    await harness.dispatchToBackground(
      { type: "diagram-frame-ready", token: readyToken },
      {
        frameId: 9,
        url: "https://excalidraw.com/#json=222,key",
        tab: {
          id: 21,
          url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
        } as chrome.tabs.Tab,
      },
    );

    harness.executeScript
      .mockResolvedValueOnce([{ result: true }])
      .mockResolvedValueOnce([
        { result: { ok: true, svg: "<svg viewBox='0 0 10 10'></svg>" } },
      ]);

    const readyOutcome = await harness.dispatchToBackground(
      {
        type: "export-diagram-svg",
        url: "https://excalidraw.com/#json=222,key",
        frameToken: readyToken,
      },
      { frameId: 0, url: `${TEST_EXTENSION_ORIGIN}src/index.html` },
    );

    expect(readyOutcome).toEqual({
      ok: true,
      svg: "<svg viewBox='0 0 10 10'></svg>",
    });

    expect(harness.executeScript).toHaveBeenCalledTimes(3);

    const invalidSvgToken = `${DIAGRAM_FRAME_PREFIX}bad-svg`;

    await harness.dispatchToBackground(
      { type: "diagram-frame-ready", token: invalidSvgToken },
      {
        frameId: 9,
        url: "https://excalidraw.com/",
        tab: {
          id: 21,
          url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
        } as chrome.tabs.Tab,
      },
    );

    harness.executeScript.mockResolvedValueOnce([
      { result: { ok: true, svg: "not-svg-markup" } },
    ]);

    const invalidSvgOutcome = await harness.dispatchToBackground(
      {
        type: "export-diagram-svg",
        url: "https://excalidraw.com/",
        frameToken: invalidSvgToken,
      },
      { frameId: 0, url: `${TEST_EXTENSION_ORIGIN}src/index.html` },
    );

    expect(invalidSvgOutcome).toEqual({
      ok: false,
      error: "Excalidraw SVG export produced invalid output.",
    });
  });

  it("enforces export-slides-pdf frame capture validation and builds a valid PDF envelope", async () => {
    const harness = createBridgeProtocolHarness({
      tabId: 22,
      frameId: 11,
      tabUrl: `${TEST_EXTENSION_ORIGIN}src/index.html`,
    });

    const emptyFramesToken = `${SLIDES_FRAME_PREFIX}empty`;

    await harness.dispatchToBackground(
      { type: "slides-frame-ready", token: emptyFramesToken },
      {
        frameId: 11,
        url: "https://slides.example/deck/empty",
        tab: {
          id: 22,
          url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
        } as chrome.tabs.Tab,
      },
    );

    harness.executeScript
      .mockResolvedValueOnce([{ result: undefined }])
      .mockResolvedValueOnce([
        { result: { ok: true, frames: ["invalid-uri"] } },
      ]);

    const emptyOutcome = await harness.dispatchToBackground(
      {
        type: "export-slides-pdf",
        url: "https://slides.example/deck/empty",
        frameToken: emptyFramesToken,
      },
      { frameId: 0, url: `${TEST_EXTENSION_ORIGIN}src/index.html` },
    );

    expect(emptyOutcome).toEqual({
      ok: false,
      error: "Headless slide capture produced no frames.",
    });

    const validSlidesToken = `${SLIDES_FRAME_PREFIX}valid`;

    await harness.dispatchToBackground(
      { type: "slides-frame-ready", token: validSlidesToken },
      {
        frameId: 11,
        url: "https://slides.example/deck/valid",
        tab: {
          id: 22,
          url: `${TEST_EXTENSION_ORIGIN}src/index.html`,
        } as chrome.tabs.Tab,
      },
    );

    harness.executeScript
      .mockResolvedValueOnce([{ result: undefined }])
      .mockResolvedValueOnce([
        {
          result: {
            ok: true,
            frames: [createSampleJpegDataUrl(1440, 810)],
          },
        },
      ]);

    const pdfOutcome = (await harness.dispatchToBackground(
      {
        type: "export-slides-pdf",
        url: "https://slides.example/deck/valid",
        frameToken: validSlidesToken,
      },
      { frameId: 0, url: `${TEST_EXTENSION_ORIGIN}src/index.html` },
    )) as { ok: boolean; pdfBase64: string; pageCount: number };

    expect(pdfOutcome.ok).toBe(true);
    expect(pdfOutcome.pageCount).toBe(1);

    const decodedPdf = Buffer.from(pdfOutcome.pdfBase64, "base64").toString(
      "latin1",
    );

    expect(decodedPdf.startsWith("%PDF-1.4\n")).toBe(true);
    expect(decodedPdf).toContain("/MediaBox [0 0 960 540]");
    expect(decodedPdf).toContain("/Width 1440 /Height 810");
  });
});
