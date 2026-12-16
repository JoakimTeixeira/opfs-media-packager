import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createExportFrameService,
  DIAGRAM_FRAME_PREFIX,
  SLIDES_FRAME_PREFIX,
} from "../../../background/export-frame-service.ts";

vi.mock("../../../background/export-frame-script-runner.ts", () => ({
  runExportFrameScriptInFrame: vi.fn(),
}));

import { runExportFrameScriptInFrame } from "../../../background/export-frame-script-runner.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function createService() {
  vi.stubGlobal("chrome", { runtime: { id: "extension" } });
  const service = createExportFrameService("chrome-extension://extension/");

  const ready = (token: string, overrides: Record<string, unknown> = {}) => {
    const response = vi.fn();

    service.handleExportFrameReady(
      { token },
      {
        id: "extension",
        tab: { id: 7, url: "chrome-extension://extension/download.html" },
        frameId: 3,
        url: "https://excalidraw.com/#room=example",
        ...overrides,
      } as chrome.runtime.MessageSender,
      response,
      token.startsWith(SLIDES_FRAME_PREFIX)
        ? SLIDES_FRAME_PREFIX
        : DIAGRAM_FRAME_PREFIX,
      () => true,
    );

    return response;
  };

  return { service, ready };
}

describe("export frame coordination", () => {
  it("rejects untrusted frame registrations and invalid export URLs", async () => {
    const { service, ready } = createService();

    expect(
      ready(`${DIAGRAM_FRAME_PREFIX}one`, { id: "other" }),
    ).toHaveBeenCalledWith({ ok: false });

    expect(
      ready(`${DIAGRAM_FRAME_PREFIX}one`, { frameId: 0 }),
    ).toHaveBeenCalledWith({ ok: false });

    await expect(
      service.exportExcalidrawSvg(
        "javascript:alert(1)",
        7,
        `${DIAGRAM_FRAME_PREFIX}one`,
      ),
    ).resolves.toMatchObject({ ok: false });

    await expect(
      service.exportSlidesToPdf("invalid", 7, `${SLIDES_FRAME_PREFIX}one`),
    ).resolves.toMatchObject({ ok: false });
  });

  it("resolves a waiting export when its matching frame registers", async () => {
    const { service, ready } = createService();

    vi.mocked(runExportFrameScriptInFrame).mockResolvedValue([
      {
        frameId: 3,
        documentId: "document",
        result: {
          ok: true,
          svg: "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
        },
      },
    ]);

    const token = `${DIAGRAM_FRAME_PREFIX}one`;

    const pending = service.exportExcalidrawSvg(
      "https://excalidraw.com/#room=example",
      7,
      token,
    );

    expect(ready(token)).toHaveBeenCalledWith({ ok: true });
    const result = await pending;

    expect(result.ok).toBe(true);

    expect(runExportFrameScriptInFrame).toHaveBeenCalledWith(
      7,
      3,
      expect.any(Function),
      [],
    );
  });

  it("times out an unregistered slides frame", async () => {
    vi.useFakeTimers();
    const { service } = createService();

    const pending = service.exportSlidesToPdf(
      "https://slides.example/deck",
      7,
      `${SLIDES_FRAME_PREFIX}missing`,
    );

    await vi.runAllTimersAsync();

    await expect(pending).resolves.toEqual({
      ok: false,
      error: "Hidden slides frame did not register in time.",
    });
  });
});
