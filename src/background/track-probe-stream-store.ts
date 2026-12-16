import { uniqueSubtitles } from "./subtitle-resolver.ts";
import { isDuplicateStreamForOtherTopic } from "../lib/track/track-uniqueness.ts";
import { isApiTrackPage } from "../lib/track/track-adapters.ts";
import { cleanLinkedTitle } from "./track-topic-stream-merge.ts";
import { externalRecord } from "../lib/security/external-values.ts";
import { probeKey } from "./session-keys.ts";
import type {
  ProbedStream,
  SubtitleTrack,
  TabDetectionState,
  TrackScan,
  WorkerTabProbe,
} from "./types.ts";

const TRACK_STREAM_CAPTURE_QUICK_ADVANCE_DELAY_MS = 400;
const TRACK_STREAM_CAPTURE_STANDARD_ADVANCE_DELAY_MS = 1400;
const TRACK_SUBTITLE_ATTACHMENT_ADVANCE_DELAY_MS = 250;

interface TrackProbeStreamStoreDependencies {
  readonly getTabProbe: (tabId: number) => Promise<WorkerTabProbe | null>;
  readonly getTrackScan: (scanId: string) => Promise<TrackScan | null>;
  readonly getState: (tabId: number) => Promise<TabDetectionState>;
  readonly updateTrackScan: (
    scanId: string,
    transform: (scan: TrackScan) => TrackScan | null,
  ) => Promise<TrackScan | null>;
  readonly storeDiscoveredTopic: (
    scanId: string,
    topicIndex: number,
    stream: ProbedStream,
    options?: { readonly rejectDuplicateFromOtherTopic?: boolean },
  ) => Promise<void>;
  readonly scheduleWorkerEarlyAdvance: (tabId: number, delayMs: number) => void;
}

function shouldIgnoreProbedStream(
  probe: WorkerTabProbe,
  stream: ProbedStream,
  scan: TrackScan | null,
): boolean {
  return (
    Boolean(
      probe.previousStreamKey && stream.key === probe.previousStreamKey,
    ) ||
    Boolean(
      scan &&
      isDuplicateStreamForOtherTopic(scan.discovered, probe.topicIndex, stream),
    )
  );
}

async function resolveLinkedTitleForTab(
  tabId: number,
  presetTitle: string,
  followedLinkedVideo: boolean,
): Promise<string> {
  if (presetTitle || !followedLinkedVideo) {
    return presetTitle;
  }

  const heading = externalRecord(
    await chrome.tabs
      .sendMessage(tabId, { type: "get-page-heading" })
      .catch(() => null),
  );

  if (typeof heading?.title === "string" && heading.title) {
    return heading.title;
  }

  const tab = await chrome.tabs.get(tabId).catch(() => null);

  return tab?.title ? cleanLinkedTitle(tab.title) : "";
}

export function createTrackProbeStreamStore({
  getTabProbe,
  getTrackScan,
  getState,
  updateTrackScan,
  storeDiscoveredTopic,
  scheduleWorkerEarlyAdvance,
}: TrackProbeStreamStoreDependencies) {
  async function storeProbedStream(
    tabId: number,
    stream: ProbedStream,
  ): Promise<void> {
    const probe = await getTabProbe(tabId);

    if (!probe || probe.navigated === false) {
      return;
    }

    const scan = await getTrackScan(probe.scanId);

    if (shouldIgnoreProbedStream(probe, stream, scan)) {
      return;
    }

    const tabState = await getState(tabId).catch(() => null);

    const mergedSubtitles = uniqueSubtitles([
      ...(stream.subtitles || []),
      ...(probe.pendingSubtitles || []),
      ...(tabState?.subtitles || []),
    ]);

    const linkedTitle = await resolveLinkedTitleForTab(
      tabId,
      stream.linkedTitle || probe.linkedTitle || "",
      Boolean(probe.followedLinkedVideo),
    );

    await storeDiscoveredTopic(
      probe.scanId,
      probe.topicIndex,
      { ...stream, subtitles: mergedSubtitles, linkedTitle },
      { rejectDuplicateFromOtherTopic: true },
    );

    await chrome.storage.session.set({
      [probeKey(tabId)]: Object.freeze({
        ...probe,
        lastStreamKey: stream.key,
        streamCaptured: true,
        hasSubtitles: mergedSubtitles.length > 0,
        pendingSubtitles: [],
      }),
    });

    const isApiTrack = isApiTrackPage(probe.trackUrl || stream.sourceUrl);

    scheduleWorkerEarlyAdvance(
      tabId,
      mergedSubtitles.length || isApiTrack
        ? TRACK_STREAM_CAPTURE_QUICK_ADVANCE_DELAY_MS
        : TRACK_STREAM_CAPTURE_STANDARD_ADVANCE_DELAY_MS,
    );
  }

  async function storeProbeSubtitles(
    tabId: number,
    subtitles: readonly SubtitleTrack[],
  ): Promise<void> {
    const probe = await getTabProbe(tabId);

    if (!probe || probe.navigated === false || !subtitles.length) {
      return;
    }

    const attachment = { attached: false };

    await updateTrackScan(probe.scanId, (scan) => {
      const hasDiscoveredTopic = scan.discovered.some(
        (item) => item.topicIndex === probe.topicIndex,
      );

      if (!hasDiscoveredTopic) {
        return null;
      }

      attachment.attached = true;

      return Object.freeze({
        ...scan,
        discovered: scan.discovered.map((item) =>
          item.topicIndex === probe.topicIndex
            ? Object.freeze({
                ...item,
                subtitles: uniqueSubtitles([...item.subtitles, ...subtitles]),
              })
            : item,
        ),
      });
    });

    if (!attachment.attached) {
      const bufferedSubtitles = uniqueSubtitles([
        ...(probe.pendingSubtitles || []),
        ...subtitles,
      ]);

      await chrome.storage.session.set({
        [probeKey(tabId)]: Object.freeze({
          ...probe,
          pendingSubtitles: bufferedSubtitles,
        }),
      });

      return;
    }

    if (probe.streamCaptured && !probe.hasSubtitles) {
      await chrome.storage.session.set({
        [probeKey(tabId)]: Object.freeze({ ...probe, hasSubtitles: true }),
      });

      scheduleWorkerEarlyAdvance(
        tabId,
        TRACK_SUBTITLE_ATTACHMENT_ADVANCE_DELAY_MS,
      );
    }
  }

  return Object.freeze({ storeProbedStream, storeProbeSubtitles });
}
