import type { ExternalRecord } from "../lib/security/external-values.ts";
import type { RuntimeMessageHandler, TabDetectionState } from "./types.ts";

export function clearDetectionState(
  message: ExternalRecord,
  sendResponse: Parameters<RuntimeMessageHandler>[2],
  dependencies: {
    readonly validTabId: (value: unknown) => value is number;
    readonly setState: (
      tabId: number,
      state: TabDetectionState,
    ) => Promise<void>;
  },
): boolean {
  const tabId = message.tabId;

  if (!dependencies.validTabId(tabId)) {
    sendResponse({ error: "Invalid tab." });

    return false;
  }

  chrome.tabs
    .get(tabId)
    .catch(() => null)
    .then((tab) =>
      dependencies.setState(tabId, {
        pageUrl: tab?.url || "",
        streams: [],
        subtitles: [],
      }),
    )
    .then(() => sendResponse({ ok: true }))
    .catch(() => sendResponse({ ok: false }));

  return true;
}
