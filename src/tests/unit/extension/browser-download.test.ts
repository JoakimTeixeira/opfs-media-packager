// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { createBrowserDownloadService } from "../../../browser-download.ts";

afterEach(() => vi.unstubAllGlobals());

function createService(depth = { value: 0 }) {
  return createBrowserDownloadService({
    currentSubfolder: () => "Course materials",
    recordDownloadedPath: vi.fn(),
    updateProgress: vi.fn(),
    getKeepAliveDepth: () => depth.value,
    setKeepAliveDepth: (nextDepth) => {
      depth.value = nextDepth;
    },
  });
}

test("should release a prepared filename when Chrome refuses registration", async () => {
  const sendMessage = vi.fn(async (message: { readonly type: string }) =>
    message.type === "register-download-target" ? { ok: false } : { ok: true },
  );

  vi.stubGlobal("chrome", {
    runtime: { sendMessage },
    downloads: {},
  });

  await expect(
    createService().runRegisteredDownload(
      "blob:https://example.test/download",
      "Course materials/session.mp4",
    ),
  ).rejects.toThrow("Chrome could not prepare the requested download name.");

  expect(sendMessage.mock.calls.map(([message]) => message.type)).toEqual([
    "register-download-target",
    "release-download-target",
  ]);
});

test("should keep the download page active until nested work finishes", async () => {
  const sendMessage = vi.fn(async () => ({ ok: true }));

  vi.stubGlobal("chrome", { runtime: { sendMessage }, downloads: {} });
  const depth = { value: 0 };
  const service = createService(depth);

  const result = await service.withTabKeepAlive(async () => {
    return await service.withTabKeepAlive(async () => "saved");
  });

  expect(result).toBe("saved");
  expect(depth.value).toBe(0);

  expect(sendMessage.mock.calls).toEqual([
    [{ type: "set-download-tab-keepalive", keepAlive: true }],
    [{ type: "set-download-tab-keepalive", keepAlive: false }],
  ]);
});
