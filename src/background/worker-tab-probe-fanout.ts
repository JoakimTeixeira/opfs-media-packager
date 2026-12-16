import { safeMediaUrl } from "../lib/security/security.ts";
import { isTrackPage } from "../lib/track/track-adapters.ts";
import { probeKey } from "./session-keys.ts";
import type { TrackScan, WorkerTabProbe } from "./types.ts";

const WORKER_SHARD_PROBE_DELAY_MS = 5000;

export async function fanoutDistinctUrlWorkers(
  activeScanWorkerTabs: Map<string, Set<number>>,
  workerTabConcurrency: number,
  tabId: number,
  probe: WorkerTabProbe,
  scan: TrackScan,
  remaining: number[],
  unresolvedLinks: Record<string, string>,
): Promise<number[]> {
  const cannotStartFanout =
    probe.isSidebarButtons ||
    isTrackPage(probe.trackUrl) ||
    probe.fanoutStarted;

  if (
    cannotStartFanout ||
    remaining.length <= 1 ||
    probe.workerWindowId === null
  ) {
    return remaining;
  }

  const parallelCount = Math.min(workerTabConcurrency, remaining.length);

  const buckets = Array.from({ length: parallelCount }, (_slot, shard) =>
    remaining.filter(
      (_entry, position) => position % parallelCount === shard,
    ),
  );

  const tabsSet = activeScanWorkerTabs.get(probe.scanId) || new Set([tabId]);

  activeScanWorkerTabs.set(probe.scanId, tabsSet);
  const overflow: number[] = [];

  for (const shardQueue of buckets.slice(1)) {
    const shardFirstIndex = shardQueue[0];
    const shardTopic = scan.topics[shardFirstIndex];

    const shardLinkedUrl = safeMediaUrl(
      unresolvedLinks[String(shardFirstIndex)],
    );

    const extraTab = await chrome.tabs
      .create({
        windowId: probe.workerWindowId,
        url: shardLinkedUrl || shardTopic.url,
        active: false,
      })
      .catch(() => null);

    if (!extraTab?.id) {
      overflow.push(...shardQueue);
      continue;
    }

    tabsSet.add(extraTab.id);

    const shardProbe: WorkerTabProbe = Object.freeze({
      scanId: probe.scanId,
      workerWindowId: probe.workerWindowId,
      trackUrl: probe.trackUrl,
      unresolvedLinks,
      queue: shardQueue,
      queuePos: 0,
      topicIndex: shardFirstIndex,
      navigationIndex: null,
      topicTitle: shardTopic.fileTitle,
      topicSection: shardTopic.folderPath.at(-1) || "",
      linkedTitle: "",
      navigated: true,
      navigationStarted: false,
      followedLinkedVideo: Boolean(shardLinkedUrl),
      previousStreamKey: "",
      lastStreamKey: "",
      streamCaptured: false,
      hasSubtitles: false,
      pendingSubtitles: [],
      triedApiEscalation: true,
      fanoutStarted: true,
      isSidebarButtons: false,
    });

    await chrome.storage.session.set({ [probeKey(extraTab.id)]: shardProbe });

    await chrome.alarms.create(`track-probe:${extraTab.id}`, {
      when: Date.now() + WORKER_SHARD_PROBE_DELAY_MS,
    });
  }

  return [...buckets[0], ...overflow];
}
