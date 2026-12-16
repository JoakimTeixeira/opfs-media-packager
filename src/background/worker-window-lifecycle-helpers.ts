import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { probeKey, stateKey } from "./session-keys.ts";
import type { WorkerTabProbe } from "./types.ts";

export const WORKER_INITIAL_PROBE_DELAY_MS = 5500;

export async function tryFollowLinkedVideoInWorker(
  tabId: number,
  probe: WorkerTabProbe,
): Promise<boolean> {
  if (probe.streamCaptured || probe.followedLinkedVideo) {
    return false;
  }

  const linked = externalRecord(
    await chrome.tabs
      .sendMessage(tabId, { type: "find-linked-video-in-page" })
      .catch(() => null),
  );

  const linkedUrl = safeMediaUrl(linked?.url);

  if (!linkedUrl && !linked?.clicked) {
    return false;
  }

  await chrome.storage.session.set({
    [probeKey(tabId)]: Object.freeze({
      ...probe,
      followedLinkedVideo: true,
      linkedTitle: typeof linked?.title === "string" ? linked.title : "",
      navigated: true,
      pendingSubtitles: [],
      hasSubtitles: false,
      previousStreamKey: probe.lastStreamKey || probe.previousStreamKey || "",
    }),
  });

  await chrome.storage.session.remove(stateKey(tabId));

  if (linkedUrl) {
    await chrome.tabs.update(tabId, { url: linkedUrl }).catch(() => {});
  }

  await chrome.alarms.create(`track-probe:${tabId}`, {
    when: Date.now() + WORKER_INITIAL_PROBE_DELAY_MS,
  });

  return true;
}
