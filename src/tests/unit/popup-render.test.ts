// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderPopup } from "../../popup/render.ts";
import type { PopupRenderContext } from "../../popup/types.ts";

function createPopup() {
  const context: PopupRenderContext = {
    list: document.createElement("section"),
    site: document.createElement("span"),
    initialPageUrl: "https://course.example/lesson",
    tabId: 7,
    userSelection: { downloadMode: null, segmentConcurrency: null },
    announce: vi.fn(),
  };

  vi.stubGlobal("Option", function createOption(label: string, value: string) {
    const option = document.createElement("option");

    option.textContent = label;
    option.value = value;

    return option;
  });

  const sendMessage = vi.fn(async () => ({ ok: false }));
  const set = vi.fn(async () => {});

  vi.stubGlobal("chrome", {
    runtime: { sendMessage },
    storage: { local: { set } },
  });

  return { context, sendMessage, set };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("popup rendering", () => {
  it("shows empty and track states and reports failed scans", async () => {
    const { context, sendMessage } = createPopup();

    renderPopup({ preferredQualityLabel: "" }, context);
    expect(context.list.textContent).toContain("No HLS manifest");

    const outline = {
      title: "Course",
      topics: [
        {
          id: "first",
          url: "https://course.example/first",
          fileTitle: "Introduction",
          folderPath: [],
        },
      ],
    };

    renderPopup(
      {
        preferredQualityLabel: "",
        pageUrl: "https://course.example/lesson",
        trackOutline: outline,
      },
      context,
    );

    expect(context.site.textContent).toBe("course.example");
    context.list.querySelector<HTMLButtonElement>(".scan")?.click();
    await vi.waitFor(() => expect(context.announce).toHaveBeenCalled());

    expect(sendMessage).toHaveBeenCalledWith({
      type: "start-track-scan",
      outline,
      sourceTabId: 7,
    });

    expect(context.list.querySelector(".scan")?.textContent).toContain(
      "Try again",
    );
  });

  it("updates stream controls when switching to documents only", () => {
    const { context, set } = createPopup();

    renderPopup(
      {
        preferredQualityLabel: "720p",
        streams: [
          {
            key: "video",
            title: "Lesson",
            url: "https://media.example/video.m3u8",
            qualityOptions: [
              { label: "720p", url: "https://media.example/720.m3u8" },
            ],
          },
        ],
        documents: {
          markdown: "Notes",
          images: [],
          pdfs: [],
          diagrams: [],
          slides: [],
        },
      },
      context,
    );

    const mode =
      context.list.querySelector<HTMLSelectElement>(".download-mode");

    const quality = context.list.querySelector<HTMLSelectElement>(".quality");

    expect(mode).not.toBeNull();

    if (!mode || !quality) {
      throw new Error("Missing stream controls");
    }

    mode.value = "documents";
    mode.dispatchEvent(new Event("change"));
    expect(quality.disabled).toBe(true);

    expect(
      context.list.querySelector<HTMLButtonElement>(".download")?.disabled,
    ).toBe(false);

    expect(set).toHaveBeenCalledWith({ trackDownloadMode: "documents" });
  });

  it("resets copy feedback after copying the stream URL", async () => {
    vi.useFakeTimers();
    const { context } = createPopup();
    const writeText = vi.fn(async () => {});

    vi.spyOn(navigator, "clipboard", "get").mockReturnValue({
      writeText,
    } as unknown as Clipboard);

    renderPopup(
      {
        preferredQualityLabel: "",
        streams: [
          {
            key: "video",
            title: "Lesson",
            url: "https://media.example/video.m3u8",
          },
        ],
      },
      context,
    );

    const button =
      context.list.querySelector<HTMLButtonElement>(".icon-button");

    button?.click();
    await vi.runAllTimersAsync();
    expect(writeText).toHaveBeenCalledWith("https://media.example/video.m3u8");
    expect(button?.title).toBe("Copy M3U8 URL");
  });
});
