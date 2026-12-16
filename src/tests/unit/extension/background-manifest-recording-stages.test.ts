import { afterEach, describe, expect, test, vi } from "vitest";
import { prepareManifestRecording } from "../../../background/manifest-recording-stages.ts";

const TEST_SOURCE_TAB_ID = 7;
const HTTP_NOT_FOUND_TEST_STATUS = 404;
const HTTP_SUCCESS_TEST_STATUS = 200;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("manifest recording preparation", () => {
  test("should skip unsuccessful manifest responses before reading tab state", async () => {
    const getTab = vi.fn();

    vi.stubGlobal("chrome", {
      tabs: { get: getTab },
      runtime: { getURL: () => "chrome-extension://example/" },
    });

    const prepared = await prepareManifestRecording(
      {
        url: "https://media.example.test/course/master.m3u8",
        tabId: TEST_SOURCE_TAB_ID,
        statusCode: HTTP_NOT_FOUND_TEST_STATUS,
      } as chrome.webRequest.OnCompletedDetails,
      {
        capturedInHiddenFrame: vi.fn().mockResolvedValue(false),
        enqueueDetection: async (task) => task(),
        clearExtensionPageState: vi.fn(),
      },
    );

    expect(prepared).toBeNull();
    expect(getTab).not.toHaveBeenCalled();
  });

  test("should retain the active page context for successful HLS responses", async () => {
    vi.stubGlobal("chrome", {
      tabs: {
        get: vi.fn().mockResolvedValue({
          url: "https://academy.example.test/c/course-a/lessons/intro",
          title: "Introduction",
        }),
      },
      runtime: { getURL: () => "chrome-extension://example/" },
    });

    await expect(
      prepareManifestRecording(
        {
          url: "https://media.example.test/course/master.m3u8",
          tabId: TEST_SOURCE_TAB_ID,
          statusCode: HTTP_SUCCESS_TEST_STATUS,
        } as chrome.webRequest.OnCompletedDetails,
        {
          capturedInHiddenFrame: vi.fn().mockResolvedValue(false),
          enqueueDetection: async (task) => task(),
          clearExtensionPageState: vi.fn(),
        },
      ),
    ).resolves.toEqual({
      tabId: TEST_SOURCE_TAB_ID,
      pageUrl: "https://academy.example.test/c/course-a/lessons/intro",
      tabTitle: "Introduction",
    });
  });
});
