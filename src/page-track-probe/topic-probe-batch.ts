import type { HeadlessProbeResult, ProbeTopicInput } from "./types.ts";

interface ProbeRateLimiterState {
  tripped: boolean;
  consecutive429s: number;
}

interface TopicProbeBatchDependencies {
  readonly apiTrackConcurrency: number;
  readonly originRateLimiter: ProbeRateLimiterState;
  readonly probeSingleTopicHeadless: (
    topic: ProbeTopicInput,
  ) => Promise<HeadlessProbeResult>;
}

export function createTopicProbeBatch(
  dependencies: TopicProbeBatchDependencies,
) {
  const { apiTrackConcurrency, originRateLimiter, probeSingleTopicHeadless } =
    dependencies;

  function emitUnresolvedProbeTopic(
    requestId: string,
    topicIndex: number,
    result: HeadlessProbeResult,
    unresolvedIndices: number[],
    unresolvedLinks: Record<string, string>,
    unresolvedLinkLists: Record<string, readonly string[]>,
  ): void {
    if (
      result.stream &&
      (result.stream.mediaUrl || result.stream.url || result.stream.documents)
    ) {
      window.postMessage(
        {
          source: "opfs-media-packager",
          type: "track-topic-probed",
          requestId,
          topicIndex,
          stream: result.stream,
          partial: true,
        },
        location.origin,
      );
    }

    unresolvedIndices.push(topicIndex);

    if (result.linkedUrl) {
      unresolvedLinks[String(topicIndex)] = result.linkedUrl;
    }

    if (result.linkedUrls?.length) {
      unresolvedLinkLists[String(topicIndex)] = result.linkedUrls;
    }
  }

  async function handleBatchProbe(
    requestId: string,
    items: readonly ProbeTopicInput[],
  ): Promise<void> {
    window.postMessage(
      {
        source: "opfs-media-packager",
        type: "probe-track-topics-ack",
        requestId,
      },
      location.origin,
    );

    originRateLimiter.tripped = false;
    originRateLimiter.consecutive429s = 0;
    const batchState = { rateLimited: false };
    const unresolvedIndices: number[] = [];
    const unresolvedLinks: Record<string, string> = {};
    const unresolvedLinkLists: Record<string, readonly string[]> = {};
    const queue = [...items];

    const workerCount = Math.min(
      apiTrackConcurrency,
      Math.max(items.length, 1),
    );

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (queue.length > 0 && !batchState.rateLimited) {
          const item = queue.shift();

          if (!item) {
            break;
          }

          const result = await probeSingleTopicHeadless(item);

          if (result.rateLimited) {
            batchState.rateLimited = true;
            unresolvedIndices.push(item.topicIndex);
            break;
          }

          if (!result.checked) {
            emitUnresolvedProbeTopic(
              requestId,
              item.topicIndex,
              result,
              unresolvedIndices,
              unresolvedLinks,
              unresolvedLinkLists,
            );

            continue;
          }

          window.postMessage(
            {
              source: "opfs-media-packager",
              type: "track-topic-probed",
              requestId,
              topicIndex: item.topicIndex,
              stream: result.stream,
            },
            location.origin,
          );
        }
      }),
    );

    if (batchState.rateLimited) {
      for (const skipped of queue) {
        unresolvedIndices.push(skipped.topicIndex);
      }
    }

    window.postMessage(
      {
        source: "opfs-media-packager",
        type: "track-topics-probe-done",
        requestId,
        unresolvedIndices,
        unresolvedLinks,
        unresolvedLinkLists,
        rateLimited: batchState.rateLimited,
      },
      location.origin,
    );
  }

  return Object.freeze({ handleBatchProbe });
}
