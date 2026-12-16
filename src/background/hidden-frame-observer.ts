import { isApiTrackPage } from "../lib/track/track-adapters.ts";
import { mergeCapturedStream } from "./track-topic-stream-merge.ts";
import { STREAM_RECHECK_DELAY_MILLISECONDS } from "./track-scan-timing.ts";
import type {
  FinalizeHiddenFrameContext,
  HiddenFrameObservationOptions,
  HiddenFrameProbe,
  HiddenFrameTopicOutcome,
  ProbedStream,
  SubtitleTrack,
  TimerHandle,
} from "./types.ts";

const HIDDEN_FRAME_QUICK_CAPTURE_DELAY_MS = 400;
const HIDDEN_FRAME_STANDARD_CAPTURE_DELAY_MS = 1200;
const HIDDEN_FRAME_OBSERVATION_TIMEOUT_MS = 7500;

export interface HiddenFrameObserver {
  readonly promise: Promise<HiddenFrameTopicOutcome>;
  readonly abort: () => void;
}

interface HiddenFrameObserverState {
  capturedStream: ProbedStream | null;
  readonly subtitles: SubtitleTrack[];
  done: boolean;
  timer: TimerHandle | null;
}

interface HiddenFrameObserverDependencies {
  readonly hiddenFrameKey: (tabId: number, frameId: number) => string;
  readonly nextAuthorizationRuleId: () => number;
  readonly hiddenFrameProbes: Map<string, HiddenFrameProbe>;
  readonly finalizeHiddenFrameTopic: (
    context: FinalizeHiddenFrameContext,
  ) => Promise<HiddenFrameTopicOutcome>;
}

function scheduleObserverFinish(
  finish: () => Promise<void>,
  delayMs: number,
): TimerHandle {
  return setTimeout(() => {
    finish().catch(() => {});
  }, delayMs);
}

function buildHiddenFrameObserverEntry(
  options: HiddenFrameObservationOptions,
  state: HiddenFrameObserverState,
  slotRuleId: number,
  schedule: (delayMs: number) => void,
): HiddenFrameProbe {
  const isApi = isApiTrackPage(options.targetUrl);

  return {
    scanId: options.scanId,
    topicIndex: options.topicIndex,
    sourceUrl: options.targetUrl,
    topicTitle: options.item.fileTitle,
    ruleId: slotRuleId,
    onStream(stream) {
      if (state.done) {
        return;
      }

      if (
        (options.previousStreamKey &&
          stream.key === options.previousStreamKey) ||
        options.excludedStreamKeys?.has(stream.key)
      ) {
        return;
      }

      state.capturedStream = mergeCapturedStream(state.capturedStream, stream);

      const hasSubtitles =
        (state.capturedStream.subtitles?.length || 0) > 0 ||
        state.subtitles.length > 0;

      schedule(
        hasSubtitles || isApi
          ? HIDDEN_FRAME_QUICK_CAPTURE_DELAY_MS
          : HIDDEN_FRAME_STANDARD_CAPTURE_DELAY_MS,
      );
    },
    onSubtitles(tracks) {
      if (state.done || !tracks.length) {
        return;
      }

      state.subtitles.push(...tracks);

      if (state.capturedStream) {
        schedule(STREAM_RECHECK_DELAY_MILLISECONDS);
      }
    },
  };
}

export function createHiddenFrameObserverService({
  hiddenFrameKey,
  nextAuthorizationRuleId,
  hiddenFrameProbes,
  finalizeHiddenFrameTopic,
}: HiddenFrameObserverDependencies) {
  function createHiddenFrameObserver(
    options: HiddenFrameObservationOptions,
  ): HiddenFrameObserver {
    const key = hiddenFrameKey(options.sourceTabId, options.frameId);
    const slotRuleId = nextAuthorizationRuleId();

    const state: HiddenFrameObserverState = {
      capturedStream: null,
      subtitles: [],
      done: false,
      timer: null,
    };

    const stopObserver = (): boolean => {
      if (state.done) {
        return false;
      }

      state.done = true;

      if (state.timer !== null) {
        clearTimeout(state.timer);
      }

      hiddenFrameProbes.delete(key);

      return true;
    };

    const holder: { abort: () => void } = { abort: () => {} };

    const promise = new Promise<HiddenFrameTopicOutcome>((resolve) => {
      holder.abort = () => {
        if (!stopObserver()) {
          return;
        }

        chrome.declarativeNetRequest
          .updateSessionRules({ removeRuleIds: [slotRuleId] })
          .catch(() => {});

        resolve(
          Object.freeze({
            captured: false,
            streamKey: options.previousStreamKey,
          }),
        );
      };

      const finish = async (): Promise<void> => {
        if (!stopObserver()) {
          return;
        }

        const outcome = await finalizeHiddenFrameTopic({
          ...options,
          slotRuleId,
          capturedStream: state.capturedStream,
          subtitles: state.subtitles,
        });

        resolve(outcome);
      };

      const schedule = (delayMs: number): void => {
        if (state.timer !== null) {
          clearTimeout(state.timer);
        }

        state.timer = scheduleObserverFinish(finish, delayMs);
      };

      hiddenFrameProbes.set(
        key,
        buildHiddenFrameObserverEntry(options, state, slotRuleId, schedule),
      );

      schedule(options.initialTimeoutMs || HIDDEN_FRAME_OBSERVATION_TIMEOUT_MS);
    });

    return Object.freeze({ promise, abort: () => holder.abort() });
  }

  return Object.freeze({ createHiddenFrameObserver });
}
