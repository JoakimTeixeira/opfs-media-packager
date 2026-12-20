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

function makeBatch(
  prefix: string,
  kind: TrackResourceProgress["kind"],
  count: number,
): TrackResourceProgress[] {
  return Array.from({ length: count }, (_unused, index) =>
    makeResource(`${prefix}-${index}`, kind, "pending", 0),
  );
}

function completeRange(
  state: ReturnType<typeof createTrackEtaState>,
  resources: TrackResourceProgress[],
  startIndex: number,
  count: number,
  durationMs: number,
  initialClockMs = 0,
): { state: ReturnType<typeof createTrackEtaState>; clockMs: number } {
  return Array.from({ length: count }).reduce<{
    state: ReturnType<typeof createTrackEtaState>;
    clockMs: number;
  }>(
    (acc, _unused, offset) => {
      const index = startIndex + offset;

      const start = {
        ...resources[index],
        status: "downloading" as const,
        percentage: 0,
      };

      resources[index] = start;

      const afterStart = recordTrackEtaSample(
        acc.state,
        resources,
        acc.clockMs,
        start,
      );

      const done = {
        ...resources[index],
        status: "completed" as const,
        percentage: 100,
      };

      resources[index] = done;

      return {
        state: recordTrackEtaSample(
          afterStart,
          resources,
          acc.clockMs + durationMs,
          done,
        ),
        clockMs: acc.clockMs + durationMs,
      };
    },
    { state, clockMs: initialClockMs },
  );
}

test("should format countdown labels with progressive rounding", () => {
  assert.equal(formatTrackCountdown(null), "");
  assert.equal(formatTrackCountdown(0), "");
  assert.equal(formatTrackCountdown(-500), "");
  assert.equal(formatTrackCountdown(Number.NaN), "");
  assert.equal(formatTrackCountdown(44_100), "~45s left");
  assert.equal(formatTrackCountdown(85_000), "~1m 25s left");
  assert.equal(formatTrackCountdown(182_000), "~3m 05s left");
  assert.equal(formatTrackCountdown(185_000), "~3m 05s left");
  assert.equal(formatTrackCountdown(598_000), "~10m left");
  assert.equal(formatTrackCountdown(900_000), "~15m left");
  assert.equal(formatTrackCountdown(3_590_000), "~1h 00m left");
  assert.equal(formatTrackCountdown(3_729_000), "~1h 02m left");
});

test("should return null ETA until enough active elapsed time is observed", () => {
  const initial = createTrackEtaState();
  const idle = [makeResource("video-1", "video", "pending", 0)];
  const reset = recordTrackEtaSample(initial, idle, 1000);

  assert.equal(estimateTrackRemainingMs(reset, idle, 1000), null);

  const started = [makeResource("video-1", "video", "downloading", 0)];
  const afterStart = recordTrackEtaSample(reset, started, 1000, started[0]);

  assert.equal(estimateTrackRemainingMs(afterStart, started, 1000), null);

  const early = [makeResource("video-1", "video", "downloading", 10)];
  const afterEarly = recordTrackEtaSample(afterStart, early, 1200, early[0]);

  assert.equal(estimateTrackRemainingMs(afterEarly, early, 1200), null);
});

test("should estimate remaining time, cap live decay on stalls, and clear on completion", () => {
  const resources0 = [makeResource("video-1", "video", "downloading", 0)];

  const state1 = recordTrackEtaSample(
    createTrackEtaState(),
    resources0,
    0,
    resources0[0],
  );

  const resources1 = [makeResource("video-1", "video", "downloading", 25)];

  const state2 = recordTrackEtaSample(
    state1,
    resources1,
    10_000,
    resources1[0],
  );

  assert.equal(estimateTrackRemainingMs(state2, resources1, 10_000), 30_000);
  assert.equal(estimateTrackRemainingMs(state2, resources1, 15_000), 25_000);
  assert.equal(estimateTrackRemainingMs(state2, resources1, 40_000), 15_000);

  const done = [makeResource("video-1", "video", "completed", 100)];
  const state3 = recordTrackEtaSample(state2, done, 40_000, done[0]);

  assert.equal(estimateTrackRemainingMs(state3, done, 40_000), null);
});

test("should keep heterogeneous track ETA realistic when fast resources finish before videos", () => {
  const resources = [
    ...makeBatch("md", "markdown", 40),
    ...makeBatch("img", "image", 30),
    ...makeBatch("sub", "subtitle", 30),
    ...makeBatch("vid", "video", 30),
  ];

  const completed = completeRange(
    createTrackEtaState(),
    resources,
    0,
    100,
    400,
  );

  const remainingMs = estimateTrackRemainingMs(
    completed.state,
    resources,
    completed.clockMs,
  );

  assert.ok(remainingMs !== null);
  assert.ok(remainingMs >= 20 * 60_000);
  assert.ok(remainingMs <= 26 * 60_000);
});

test("should decrease smoothly during a slow video without climbing indefinitely", () => {
  const resources = [
    ...makeBatch("md", "markdown", 20),
    makeResource("vid-1", "video", "pending", 0),
    makeResource("vid-2", "video", "pending", 0),
  ];

  const afterDocs = completeRange(createTrackEtaState(), resources, 0, 20, 300);

  resources[20] = { ...resources[20], status: "downloading", percentage: 0 };

  const started = recordTrackEtaSample(
    afterDocs.state,
    resources,
    afterDocs.clockMs,
    resources[20],
  );

  const run = Array.from({ length: 18 }).reduce<{
    state: ReturnType<typeof createTrackEtaState>;
    clockMs: number;
    estimates: number[];
  }>(
    (acc, _unused, step) => {
      const nextClockMs = acc.clockMs + 2500;

      resources[20] = {
        ...resources[20],
        status: "downloading",
        percentage: (step + 1) * 5,
      };

      const nextState = recordTrackEtaSample(
        acc.state,
        resources,
        nextClockMs,
        resources[20],
      );

      const estimate = estimateTrackRemainingMs(
        nextState,
        resources,
        nextClockMs,
      );

      return {
        state: nextState,
        clockMs: nextClockMs,
        estimates:
          estimate === null ? acc.estimates : [...acc.estimates, estimate],
      };
    },
    { state: started, clockMs: afterDocs.clockMs, estimates: [] },
  );

  const transitions = run.estimates
    .slice(1)
    .map((current, index) => current - run.estimates[index]);

  assert.ok(run.estimates.length >= 15);
  assert.ok(Math.max(...transitions) <= 3_000);
  assert.ok(run.estimates.at(-1)! < run.estimates[0]);
});

test("should resist single-item outliers and damp sudden slowdowns asymmetrically", () => {
  const resources = makeBatch("vid", "video", 6);

  const baseline = completeRange(
    createTrackEtaState(),
    resources,
    0,
    3,
    20_000,
  );

  const afterOutlier = completeRange(
    baseline.state,
    resources,
    3,
    1,
    200_000,
    baseline.clockMs,
  );

  const remainingMs = estimateTrackRemainingMs(
    afterOutlier.state,
    resources,
    afterOutlier.clockMs,
  );

  assert.ok(remainingMs !== null);
  assert.ok(remainingMs < 120_000);

  // Early in-flight tick (< 25%) on a subsequent video blends with the learned kind duration.
  resources[4] = { ...resources[4], status: "downloading", percentage: 0 };

  const startedNext = recordTrackEtaSample(
    afterOutlier.state,
    resources,
    afterOutlier.clockMs,
    resources[4],
  );

  resources[4] = { ...resources[4], status: "downloading", percentage: 10 };

  const earlyNext = recordTrackEtaSample(
    startedNext,
    resources,
    afterOutlier.clockMs + 2000,
    resources[4],
  );

  const blendedMs = estimateTrackRemainingMs(
    earlyNext,
    resources,
    afterOutlier.clockMs + 2000,
  );

  assert.ok(blendedMs !== null);
  assert.ok(blendedMs > 20_000);
});

test("should ignore skipped resources and long idle pauses on the active clock", () => {
  const resources = [
    makeResource("skipped-doc", "markdown", "skipped", 100),
    makeResource("video-1", "video", "downloading", 0),
  ];

  const state1 = recordTrackEtaSample(
    createTrackEtaState(),
    resources,
    0,
    resources[1],
  );

  const progressed = [
    makeResource("skipped-doc", "markdown", "skipped", 100),
    makeResource("video-1", "video", "downloading", 20),
  ];

  const state2 = recordTrackEtaSample(state1, progressed, 2000, progressed[1]);

  assert.equal(estimateTrackRemainingMs(state2, progressed, 2000), 8000);

  const afterPause = [
    makeResource("skipped-doc", "markdown", "skipped", 100),
    makeResource("video-1", "video", "downloading", 40),
  ];

  const state3 = recordTrackEtaSample(
    state2,
    afterPause,
    60_000,
    afterPause[1],
  );

  assert.equal(state3.totalActiveElapsedMs, 2000);
  assert.equal(state3.activeClockMs, 2000);

  const done = [
    makeResource("skipped-doc", "markdown", "skipped", 100),
    makeResource("video-1", "video", "completed", 100),
  ];

  const state4 = recordTrackEtaSample(state3, done, 65_000, done[1]);

  assert.equal(state4.kindStats.video?.count, 1);
  assert.equal(state4.kindStats.video?.totalMs, 7000);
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

  assert.equal(withoutStart.kindStats.markdown, undefined);

  const withStart = recordTrackEtaSample(
    initial,
    [
      makeResource("md-1", "markdown", "downloading", 0),
      makeResource("vid-1", "video", "pending", 0),
    ],
    2000,
    makeResource("md-1", "markdown", "downloading", 0),
  );

  const sameTick = recordTrackEtaSample(
    withStart,
    resources,
    2000,
    resources[0],
  );

  assert.equal(sameTick.kindStats.markdown, undefined);

  assert.equal(
    recordTrackEtaSample(withStart, resources, 3000).totalActiveUnits,
    100,
  );

  assert.equal(estimateTrackRemainingMs(initial, [], 1000), null);
});
