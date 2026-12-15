import type { ProbedStream } from "./types.ts";

interface HiddenFrameNetworkCaptureDependencies {
  readonly resolveHiddenFrameProbe: (
    tabId: number,
    frameId: number,
    parentFrameId: number,
  ) => {
    readonly sourceUrl: string;
    readonly ruleId: number;
    readonly topicTitle: string;
    readonly onStream: (stream: ProbedStream) => void;
  } | null;
  readonly buildProbedStream: (
    url: string,
    sourceUrl: string,
    subtitles: readonly [],
    ruleId: number,
    title: string,
    tabId: number,
  ) => Promise<ProbedStream | null>;
}

export function createHiddenFrameNetworkCapture({
  resolveHiddenFrameProbe,
  buildProbedStream,
}: HiddenFrameNetworkCaptureDependencies) {
  return async function capturedInHiddenFrame(
    details: chrome.webRequest.OnCompletedDetails,
  ): Promise<boolean> {
    const frameProbe = resolveHiddenFrameProbe(
      details.tabId,
      details.frameId,
      details.parentFrameId,
    );

    if (!frameProbe) {
      return false;
    }

    const built = await buildProbedStream(
      details.url,
      frameProbe.sourceUrl,
      [],
      frameProbe.ruleId,
      frameProbe.topicTitle,
      details.tabId,
    );

    if (built) {
      frameProbe.onStream(built);
    }

    return true;
  };
}
