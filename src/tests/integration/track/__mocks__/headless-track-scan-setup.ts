import type { ExternalValue } from "../../../../lib/security/external-values.ts";
import {
  type MessageSender,
  EXT_ID,
  EXT_ORIGIN,
  type ApiTopic,
  TRACK_ORIGIN,
  type TrackScanRecord,
} from "./headless-track-scan-types.ts";
import {
  realSetTimeout,
  createHarness,
} from "./headless-track-scan-harness.ts";

globalThis.setTimeout = ((
  callback: (...args: ExternalValue[]) => void,
  delayMs = 0,
  ...args: ExternalValue[]
) =>
  realSetTimeout(
    callback,
    delayMs > 20 ? Math.min(15, Math.ceil(delayMs / 40)) : delayMs,
    ...args,
  )) as ExternalValue as typeof globalThis.setTimeout;

export const harness = createHarness();

globalThis.chrome = harness.chromeMock as ExternalValue as typeof chrome;

globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) =>
  harness.mockFetch(url, init)) as ExternalValue as typeof fetch;

await import("../../../../background.ts");

export const extSender: MessageSender = Object.freeze({
  id: EXT_ID,
  url: `${EXT_ORIGIN}src/popup.html`,
  frameId: 0,
});

export function makeApiTopics(count: number): ApiTopic[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(7465 + index),
    url: `${TRACK_ORIGIN}/courses/uuid-1/177/168/${136 + Math.floor(index / 7)}/conteudos?capitulo=${136 + Math.floor(index / 7)}&conteudo=${7465 + index}`,
    fileTitle: `1.${index + 1} Topic ${index + 1}`,
    folderPath: ["Track", "Section 1"],
  }));
}

export async function waitForScanReady(
  scanId: string,
  timeoutMs = 4000,
): Promise<TrackScanRecord> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const response = await harness.sendRuntimeMessage(
      { type: "get-track-scan", scanId },
      extSender,
    );

    if (response?.scan?.status === "ready") {
      return response.scan;
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }

  const latest = await harness.sendRuntimeMessage(
    { type: "get-track-scan", scanId },
    extSender,
  );

  if (latest?.scan?.status === "ready") {
    return latest.scan;
  }

  throw new Error(
    `Track scan did not become ready within ${timeoutMs} ms (last status: ${latest?.scan?.status ?? "missing"})`,
  );
}
