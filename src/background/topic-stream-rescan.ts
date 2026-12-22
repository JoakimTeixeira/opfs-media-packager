import { safeMediaUrl, validTabId } from "../lib/security/security.ts";
import type { UsableTrackTopic } from "../lib/track/track-plan.ts";
import type {
  DiscoveredTopicStream,
  ProbedStream,
  TrackScan,
} from "./types.ts";

const DEFAULT_ATTEMPT_TIMEOUT_MS = 75_000;
const DEFAULT_POLL_INTERVAL_MS = 1000;

export interface TopicRescanRequest {
  readonly trackTopic: UsableTrackTopic;
  readonly trackUrl: string;
  readonly sourceTabId: number | null;
  readonly sourceUrl: string;
  readonly embedUrl: string;
  readonly isPrimary: boolean;
}

export interface TopicRescanDependencies {
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly setTrackScan: (scan: TrackScan) => Promise<void>;
  readonly markTrackScanReady: (scanId: string) => Promise<TrackScan | null>;
  readonly removeTrackScan: (scanId: string) => Promise<void>;
  readonly runHeadlessTrackScan: (
    scanId: string,
    sourceTabId: number | null,
  ) => Promise<void>;
  readonly resolveSourceTab: (
    tabId: number | null,
    address: string,
  ) => Promise<number | null>;
  readonly attemptTimeoutMs?: number;
  readonly pollIntervalMs?: number;
  readonly now?: () => number;
  readonly wait?: (milliseconds: number) => Promise<void>;
}

function sameOrigin(firstUrl: string | undefined, secondUrl: string): boolean {
  try {
    return new URL(firstUrl ?? "").origin === new URL(secondUrl).origin;
  } catch {
    return false;
  }
}

/**
 * Keeps the saved source tab only while it is still open on the same website
 * as the Topic, because a closed or navigated tab cannot run the scan probes.
 */
export async function resolveLiveSourceTab(
  tabId: number | null,
  address: string,
): Promise<number | null> {
  if (!validTabId(tabId)) {
    return null;
  }

  try {
    const tab = await chrome.tabs.get(tabId);

    return sameOrigin(tab.url, address) ? tabId : null;
  } catch {
    return null;
  }
}

function matchesExtraVideo(
  extra: { readonly sourceUrl: string; readonly embedUrl?: string },
  request: Pick<TopicRescanRequest, "sourceUrl" | "embedUrl">,
): boolean {
  const sameSource =
    Boolean(request.sourceUrl) && extra.sourceUrl === request.sourceUrl;

  const sameEmbed =
    Boolean(request.embedUrl) && extra.embedUrl === request.embedUrl;

  return sameSource || sameEmbed;
}

/**
 * Picks the fresh stream for the video that needs a new link. A primary video
 * uses the Topic's main stream. An extra video must match its own linked
 * source so it is never replaced by the primary video.
 */
export function selectRescannedStream(
  discovered: readonly DiscoveredTopicStream[],
  request: Pick<TopicRescanRequest, "isPrimary" | "sourceUrl" | "embedUrl">,
): ProbedStream | null {
  const topic = discovered.find((entry) => entry.topicIndex === 0);

  if (!topic) {
    return null;
  }

  if (request.isPrimary) {
    return safeMediaUrl(topic.url) ? topic : null;
  }

  const extra = topic.extraVideos?.find((candidate) =>
    matchesExtraVideo(candidate, request),
  );

  if (!extra || !safeMediaUrl(extra.url)) {
    return null;
  }

  return { ...extra, detectedAt: Date.now() };
}

function ephemeralScan(
  topic: UsableTrackTopic,
  scanId: string,
  trackUrl: string,
): TrackScan {
  return {
    id: scanId,
    title: topic.fileTitle,
    topics: [topic],
    discovered: [],
    nextTopicIndex: 0,
    currentTopicIndex: null,
    status: "scanning",
    ...(trackUrl ? { trackUrl } : {}),
    startedAt: Date.now(),
  };
}

function fallbackTopics(
  request: TopicRescanRequest,
): readonly UsableTrackTopic[] {
  const { trackTopic, trackUrl } = request;

  if (!trackUrl || trackUrl === trackTopic.url) {
    return [trackTopic];
  }

  return [trackTopic, { ...trackTopic, url: trackUrl }];
}

function defaultWait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

/**
 * Re-runs the Track scan tiers for one Topic so a video link that expired can
 * be found again. The scan lives in a temporary record that is always removed.
 */
export function createTopicStreamRescanner(
  dependencies: TopicRescanDependencies,
) {
  const {
    getTrackScan,
    setTrackScan,
    markTrackScanReady,
    removeTrackScan,
    runHeadlessTrackScan,
    resolveSourceTab,
    attemptTimeoutMs = DEFAULT_ATTEMPT_TIMEOUT_MS,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    now = Date.now,
    wait = defaultWait,
  } = dependencies;

  const inFlight = new Map<string, Promise<ProbedStream | null>>();

  async function pollUntilReady(
    scanId: string,
    deadlineMs: number,
  ): Promise<TrackScan | null> {
    const scan = await getTrackScan(scanId);

    if (!scan || scan.status === "ready" || now() >= deadlineMs) {
      return scan;
    }

    await wait(pollIntervalMs);

    return pollUntilReady(scanId, deadlineMs);
  }

  async function scanOnce(
    topic: UsableTrackTopic,
    request: TopicRescanRequest,
  ): Promise<readonly DiscoveredTopicStream[]> {
    const scanId = crypto.randomUUID();
    // Recovery may click sidebar controls. Keep those actions in the worker.
    const tabId = await resolveSourceTab(null, topic.url);

    await setTrackScan({
      ...ephemeralScan(topic, scanId, request.trackUrl),
      sourceTabId: tabId,
    });

    try {
      await runHeadlessTrackScan(scanId, tabId).catch(() => undefined);

      const finished = await pollUntilReady(scanId, now() + attemptTimeoutMs);

      return finished?.discovered ?? [];
    } finally {
      await markTrackScanReady(scanId).catch(() => null);
      await removeTrackScan(scanId).catch(() => undefined);
    }
  }

  async function firstStream(
    topics: readonly UsableTrackTopic[],
    request: TopicRescanRequest,
  ): Promise<ProbedStream | null> {
    const [current, ...rest] = topics;

    if (!current) {
      return null;
    }

    const discovered = await scanOnce(current, request);

    return (
      selectRescannedStream(discovered, request) ?? firstStream(rest, request)
    );
  }

  function rescanTopicStream(
    request: TopicRescanRequest,
  ): Promise<ProbedStream | null> {
    const key = `${request.trackTopic.id}|${request.isPrimary}|${request.sourceUrl}`;
    const running = inFlight.get(key);

    if (running) {
      return running;
    }

    const started = firstStream(fallbackTopics(request), request).finally(
      () => {
        inFlight.delete(key);
      },
    );

    inFlight.set(key, started);

    return started;
  }

  return Object.freeze({ rescanTopicStream });
}
