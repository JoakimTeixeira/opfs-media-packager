import assert from "node:assert/strict";
import { test } from "vitest";
import {
  createTrackEtaState,
  estimateTrackRemainingMs,
  formatTrackCountdown,
  recordTrackEtaSample,
} from "../../../../lib/downloads/track-eta.ts";
import type { TrackResourceProgress } from "../../../../lib/downloads/track-resources.ts";

function makeResource(
  id: string,
  kind: TrackResourceProgress["kind"],
  status: TrackResourceProgress["status"],
  percentage: number,
): TrackResourceProgress {
  return {
    id,
    topicOrder: 0,
    topicTitle: "Topic 1",
    kind,
    ordinal: 0,
    title: id,
    status,
    percentage,
  };
}

test("should format countdown labels across seconds, minutes, hours, and empty states", () => {
  assert.equal(formatTrackCountdown(null), "");
  assert.equal(formatTrackCountdown(0), "");
  assert.equal(formatTrackCountdown(-500), "");
  assert.equal(formatTrackCountdown(Number.NaN), "");
  assert.equal(formatTrackCountdown(44_100), "~45s left");
  assert.equal(formatTrackCountdown(185_000), "~3m 05s left");
  assert.equal(formatTrackCountdown(3_729_000), "~1h 02m 09s left");
});

test("should return null ETA until enough active elapsed time is observed", () => {
  const initial = createTrackEtaState();
  const idleResources = [makeResource("video-1", "video", "pending", 0)];
  const reset = recordTrackEtaSample(initial, idleResources, 1000);

  assert.equal(estimateTrackRemainingMs(reset, idleResources, 1000), null);

  const started = [makeResource("video-1", "video", "downloading", 0)];
  const afterStart = recordTrackEtaSample(reset, started, 1000, started[0]);

  assert.equal(estimateTrackRemainingMs(afterStart, started, 1000), null);

  const earlyProgress = [makeResource("video-1", "video", "downloading", 10)];

  const afterEarly = recordTrackEtaSample(
    afterStart,
    earlyProgress,
    1200,
    earlyProgress[0],
  );

  assert.equal(estimateTrackRemainingMs(afterEarly, earlyProgress, 1200), null);
});

test("should estimate remaining time from rate, decay live, and clear on completion", () => {
  const state0 = createTrackEtaState();
  const resources0 = [makeResource("video-1", "video", "downloading", 0)];
  const state1 = recordTrackEtaSample(state0, resources0, 0, resources0[0]);

  const resources1 = [makeResource("video-1", "video", "downloading", 25)];
  const state2 = recordTrackEtaSample(state1, resources1, 2000, resources1[0]);

  const firstEstimate = estimateTrackRemainingMs(state2, resources1, 2000);

  assert.equal(firstEstimate, 6000);
  assert.equal(estimateTrackRemainingMs(state2, resources1, 3000), 5000);
  assert.equal(estimateTrackRemainingMs(state2, resources1, 9000), 1000);

  const resources2 = [makeResource("video-1", "video", "downloading", 50)];
  const state3 = recordTrackEtaSample(state2, resources2, 4000, resources2[0]);

  assert.equal(estimateTrackRemainingMs(state3, resources2, 4000), 4000);

  const done = [makeResource("video-1", "video", "completed", 100)];
  const state4 = recordTrackEtaSample(state3, done, 8000, done[0]);

  assert.equal(estimateTrackRemainingMs(state4, done, 8000), null);
});

test("should ignore skipped resources and long idle pauses when computing ETA", () => {
  const state0 = createTrackEtaState();

  const resources = [
    makeResource("skipped-doc", "markdown", "skipped", 100),
    makeResource("video-1", "video", "downloading", 0),
  ];

  const state1 = recordTrackEtaSample(state0, resources, 0, resources[1]);

  const progressed = [
    makeResource("skipped-doc", "markdown", "skipped", 100),
    makeResource("video-1", "video", "downloading", 20),
  ];

  const state2 = recordTrackEtaSample(state1, progressed, 2000, progressed[1]);

  assert.equal(estimateTrackRemainingMs(state2, progressed, 2000), 8000);

  const afterLongPause = [
    makeResource("skipped-doc", "markdown", "skipped", 100),
    makeResource("video-1", "video", "downloading", 40),
  ];

  const state3 = recordTrackEtaSample(
    state2,
    afterLongPause,
    60_000,
    afterLongPause[1],
  );

  // Idle gap > 30s is excluded from elapsed time; only 2000ms active time accumulates.
  assert.equal(state3.totalActiveElapsedMs, 2000);
});

test("should weight remaining resources by observed completed durations per resource kind", () => {
  const state0 = createTrackEtaState();

  const startResources = [
    makeResource("md-1", "markdown", "downloading", 0),
    makeResource("md-2", "markdown", "pending", 0),
    makeResource("md-3", "markdown", "pending", 0),
    makeResource("vid-1", "video", "pending", 0),
  ];

  const state1 = recordTrackEtaSample(
    state0,
    startResources,
    0,
    startResources[0],
  );

  const completedMd1 = [
    makeResource("md-1", "markdown", "completed", 100),
    makeResource("md-2", "markdown", "pending", 0),
    makeResource("md-3", "markdown", "pending", 0),
    makeResource("vid-1", "video", "pending", 0),
  ];

  const state2 = recordTrackEtaSample(
    state1,
    completedMd1,
    1000,
    completedMd1[0],
  );

  const startedMd2 = [
    makeResource("md-1", "markdown", "completed", 100),
    makeResource("md-2", "markdown", "downloading", 0),
    makeResource("md-3", "markdown", "pending", 0),
    makeResource("vid-1", "video", "pending", 0),
  ];

  const state3 = recordTrackEtaSample(state2, startedMd2, 1000, startedMd2[1]);

  const completedMd2 = [
    makeResource("md-1", "markdown", "completed", 100),
    makeResource("md-2", "markdown", "completed", 100),
    makeResource("md-3", "markdown", "pending", 0),
    makeResource("vid-1", "video", "pending", 0),
  ];

  const state4 = recordTrackEtaSample(
    state3,
    completedMd2,
    3000,
    completedMd2[1],
  );

  assert.ok(state4.completedDurationsByKind.markdown !== undefined);

  // Completed markdown took 1000ms then 2000ms -> smoothed 1400ms (used for md-3);
  // Remaining video uses blended EWMA/average rate (~1299ms) -> total 2699ms.
  assert.equal(Math.round(state4.completedDurationsByKind.markdown), 1400);
  assert.equal(estimateTrackRemainingMs(state4, completedMd2, 3000), 2699);
});

test("should handle missing resource start time, zero elapsed completion, and no-resource updates", () => {
  const initial = createTrackEtaState();

  const resources = [
    makeResource("md-1", "markdown", "completed", 100),
    makeResource("vid-1", "video", "pending", 0),
  ];

  const withoutStart = recordTrackEtaSample(
    initial,
    resources,
    1000,
    resources[0],
  );

  assert.equal(withoutStart.completedDurationsByKind.markdown, undefined);

  const withZeroElapsedStart = recordTrackEtaSample(
    initial,
    [
      makeResource("md-1", "markdown", "downloading", 0),
      makeResource("vid-1", "video", "pending", 0),
    ],
    2000,
    makeResource("md-1", "markdown", "downloading", 0),
  );

  const completedSameTick = recordTrackEtaSample(
    withZeroElapsedStart,
    resources,
    2000,
    resources[0],
  );

  assert.equal(completedSameTick.completedDurationsByKind.markdown, undefined);

  const withoutResource = recordTrackEtaSample(
    withZeroElapsedStart,
    resources,
    3000,
  );

  assert.equal(withoutResource.totalActiveUnits, 100);
  assert.equal(estimateTrackRemainingMs(initial, [], 1000), null);

  // Small rapid ticks (< 250ms each) accumulate elapsed time without setting EWMA rate.
  const tickState = [200, 400, 600, 800, 1000].reduce(
    (current, nowMs, index) => {
      const progressed = [
        makeResource("vid-1", "video", "downloading", (index + 1) * 5),
      ];

      return recordTrackEtaSample(current, progressed, nowMs, progressed[0]);
    },
    recordTrackEtaSample(
      initial,
      [makeResource("vid-1", "video", "downloading", 0)],
      0,
      makeResource("vid-1", "video", "downloading", 0),
    ),
  );

  assert.equal(tickState.ewmaRatePerMs, null);

  assert.equal(
    estimateTrackRemainingMs(
      tickState,
      [makeResource("vid-1", "video", "downloading", 25)],
      1000,
    ),
    3000,
  );
});
