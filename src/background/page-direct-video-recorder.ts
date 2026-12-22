import { isDirectVideoUrl } from "../lib/media/stream-identity.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import type { ProbedStream } from "./types.ts";
import type { TrackStreamRecorderDependencies } from "./track-stream-recorder.ts";

type DirectVideoRecorderDependencies = Pick<
  TrackStreamRecorderDependencies,
  | "enqueueDetection"
  | "synchronizePageState"
  | "buildProbedStream"
  | "mediaAuthorizationRuleId"
> & {
  readonly storeActiveTabProbedStream: (
    tabId: number,
    pageUrl: string,
    stream: ProbedStream,
  ) => Promise<void>;
};

export function createPageDirectVideoRecorder({
  enqueueDetection,
  synchronizePageState,
  buildProbedStream,
  mediaAuthorizationRuleId,
  storeActiveTabProbedStream,
}: DirectVideoRecorderDependencies) {
  const pendingDirectVideos = new Map<string, Promise<void>>();

  function recordPageDirectVideo(
    tabId: number,
    pageUrl: string,
    rawUrl: string,
  ): Promise<void> {
    const url = safeMediaUrl(rawUrl);

    if (!url || !isDirectVideoUrl(url)) {
      return Promise.resolve();
    }

    const key = `${tabId}|${pageUrl}|${url}`;
    const pending = pendingDirectVideos.get(key);

    if (pending) {
      return pending;
    }

    const operation = (async () => {
      const tab = await chrome.tabs.get(tabId).catch(() => null);

      if (tab?.url !== pageUrl) {
        return;
      }

      const alreadyRecorded = await enqueueDetection(async () => {
        const state = await synchronizePageState(tabId, pageUrl);

        return state.streams.some((stream) => stream.url === url);
      });

      if (alreadyRecorded) {
        return;
      }

      const built = await buildProbedStream(
        url,
        pageUrl,
        [],
        mediaAuthorizationRuleId,
        "",
        tabId,
      );

      const currentTab = await chrome.tabs.get(tabId).catch(() => null);

      if (built && currentTab?.url === pageUrl) {
        await storeActiveTabProbedStream(tabId, pageUrl, built);
      }
    })().finally(() => pendingDirectVideos.delete(key));

    pendingDirectVideos.set(key, operation);

    return operation;
  }

  return recordPageDirectVideo;
}
