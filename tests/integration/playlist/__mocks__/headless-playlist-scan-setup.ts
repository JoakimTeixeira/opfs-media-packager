import {
  type MessageSender,
  EXT_ID,
  EXT_ORIGIN,
  type ApiLesson,
  COURSE_ORIGIN,
  type CourseScanRecord,
} from "./headless-playlist-scan-types.ts";
import {
  realSetTimeout,
  createHarness,
} from "./headless-playlist-scan-harness.ts";

globalThis.setTimeout = ((
  callback: (...args: unknown[]) => void,
  delayMs = 0,
  ...args: unknown[]
) =>
  realSetTimeout(
    callback,
    delayMs > 20 ? Math.min(15, Math.ceil(delayMs / 40)) : delayMs,
    ...args,
  )) as unknown as typeof globalThis.setTimeout;

export const harness = createHarness();

globalThis.chrome = harness.chromeMock as unknown as typeof chrome;

globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) =>
  harness.mockFetch(url, init)) as unknown as typeof fetch;

await import("../../../../src/background.ts");

export const extSender: MessageSender = Object.freeze({
  id: EXT_ID,
  url: `${EXT_ORIGIN}src/popup.html`,
  frameId: 0,
});

export function makeApiLessons(count: number): ApiLesson[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(7465 + index),
    url: `${COURSE_ORIGIN}/courses/uuid-1/177/168/${136 + Math.floor(index / 7)}/conteudos?capitulo=${136 + Math.floor(index / 7)}&conteudo=${7465 + index}`,
    fileTitle: `1.${index + 1} Lesson ${index + 1}`,
    folderPath: ["Playlist", "Chapter 1"],
  }));
}

export async function waitForScanReady(
  scanId: string,
  timeoutMs = 4000,
): Promise<CourseScanRecord | undefined> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const response = await harness.sendRuntimeMessage(
      { type: "get-playlist-scan", scanId },
      extSender,
    );

    if (response?.scan?.status === "ready") return response.scan;
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }

  const latest = await harness.sendRuntimeMessage(
    { type: "get-playlist-scan", scanId },
    extSender,
  );

  return latest?.scan;
}
