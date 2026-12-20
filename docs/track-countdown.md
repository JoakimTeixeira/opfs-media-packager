# Track countdown estimation

During an active Track download, the progress bar shows an estimated countdown beside the overall completion percentage, such as `Track progress · 25% · ~24m left`. The estimator models durations separately for each resource kind so fast companion files cannot disguise the time required by remaining videos.

## Why a global download pace fails

A Track mixes resources whose download times differ by two orders of magnitude. A Markdown note or subtitle file often finishes in under half a second, while a full video can take 30 to 90 seconds to fetch and remux.

Consider a fictional Track with 100 fast companion files (0.5 seconds each) and 30 videos (45 seconds each). A single shared download pace behaves badly in two stages:

```text
Naive global pace (shared across all resource kinds):
  After 100 docs (50s elapsed): average pace = 0.5s per resource
  30 videos remain -> 30 * 0.5s = ~15s (or ~2m under a sluggish EWMA)

  Video 1 starts (takes 45s):
  Each slow +1% progress tick drags the shared average upward
  Countdown climbs continuously during the video
  Next batch of fast docs crashes the estimate back down again
```

The underlying mistake is treating every resource as interchangeable. Splitting statistics by kind (`video`, `slides`, `diagram`, `pdf`, `document`, `image`, `subtitle`, and `markdown`) lets the estimator predict remaining videos from video observations and empirical defaults instead of Markdown speed.

## Estimation pipeline

The estimator runs two loops: a sample update whenever resource progress changes, and a 1-second UI tick that counts down between updates.

```mermaid
flowchart TD
  Sample["Progress event arrives"] --> Clock["Advance Active-Only Clock (cap idle gap at 30s)"]
  Clock --> Started{"New downloading or completed item?"}
  Started -->|"Downloading"| Mark["Record resource start on Active-Only Clock"]
  Started -->|"Completed"| Winsor["Clamp duration and update per-kind Mean + EWMA"]
  Started -->|"Unchanged"| KindEst
  Mark --> KindEst["Estimate each remaining item's duration"]
  Winsor --> KindEst
  KindEst --> Pending["Pending item: Empirical Priors + Bayesian Shrinkage"]
  KindEst --> Active["Active item: In-Flight Progress Blending"]
  Pending --> Raw["Sum raw remaining milliseconds"]
  Active --> Raw
  Raw --> Smooth["Time-Normalized Asymmetric Smoothing (tau 4s down, 20s up)"]
  Smooth --> Tick["Live 1s tick with 15s Stall Capping"]
  Tick --> Format["Progressive Rounding for display label"]
```

_Figure: Progress samples update per-kind duration statistics on an active-only clock, sum remaining work, smooth jumps asymmetrically, and feed a stall-capped display countdown._

## Techniques and constants

Each stage in `src/lib/downloads/track-eta-model.ts`, `src/lib/downloads/track-eta.ts`, and `src/lib/downloads/track-eta-format.ts` solves one concrete failure mode.

| Technique                              | Why it exists                                                   | Rule and constants                                                                                                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Empirical Priors"                     | Prevents unseen kinds from borrowing another kind's speed       | `video: 45s`, `slides: 4s`, `diagram: 3s`, `pdf`/`document: 2s`, `image: 0.8s`, `subtitle: 0.6s`, `markdown: 0.4s`                                                                                      |
| "Bayesian Shrinkage"                   | Keeps early lucky or slow samples from dominating a kind        | `PRIOR_WEIGHT = 1`: `(1 * prior + n * observed) / (1 + n)`                                                                                                                                              |
| "Blended Mean/EWMA"                    | Balances long-run stability with recent throughput changes      | `0.65 * cumulativeMean + 0.35 * ewma` with `alpha = 0.2`                                                                                                                                                |
| "Outlier Winsorization"                | Stops one unusually long or stalled item from poisoning stats   | Global clamp `[100ms, 1h]`; once `count >= 2`, clamp to `[0.25 * mean, 3 * mean]`                                                                                                                       |
| "Active-Only Clock"                    | Excludes laptop sleep or browser pauses from duration math      | Sample gap `> 30s` (`MAX_IDLE_GAP_MS`) adds `0ms` to the clock                                                                                                                                          |
| "In-Flight Progress Blending"          | Stabilizes early ticks when a slow video has just started       | Active item `< 25%` blends live pace with kind remaining via `pct / 25`; unseen kind with an active item `>= 10%` and `>= 1s` blends pace with prior up to weight `0.8`, clamped to `[0.25x, 6x]` prior |
| "Time-Normalized Asymmetric Smoothing" | Reacts faster to genuine speedups than temporary slowdowns      | `alpha = 1 - exp(-dt / tau)` relative to `max(1s, lastEstimate - dt)`; `tau_down = 4s`, `tau_up = 20s`                                                                                                  |
| "Stall Capping"                        | Stops the clock from counting down to `~1s left` during a stall | Live 1s tick subtracts at most `15s` (`MAX_LIVE_TICK_DECAY_MS`) since the last sample                                                                                                                   |
| "Progressive Rounding"                 | Removes noisy digit flicker on long downloads                   | `< 2m`: exact seconds; `2m-9m59s`: 5s ceiling steps; `10m-59m`: whole minutes; `>= 1h`: `~Xh YYm left`                                                                                                  |

### Why smoothing uses `decayedPrevious`

A naive exponential filter compares the new raw estimate to the old estimate without accounting for time passed since that estimate. If 10 seconds elapsed during normal downloading, `rawRemainingMs` naturally dropped by 10 seconds. Comparing against `decayedPrevious = Math.max(1000, lastEstimateMs - dtMs)` ensures the smoother reacts only to genuine changes in predicted finish time rather than lagging behind normal clock progress.

### Why the countdown pauses on stalls

Between progress events, `estimateTrackRemainingMs` subtracts real wall-clock time since `lastEstimatedAtMs` so the UI feels alive every second. If the network stalls for 40 seconds, subtracting all 40 seconds would drop a 30-second video down to `~1s left` even though zero bytes arrived. Capping live decay at `15_000ms` lets the timer drift gently while holding steady until real progress resumes.

## Worked examples

### Mixed Track after fast companion files

Suppose a fictional **Architecture fundamentals** Track has 100 completed companion files (0.4s–0.8s each) and 30 pending videos (0 completed videos yet).

```text
Completed stats:
  markdown: count = 50, observed ~0.4s
  image:    count = 30, observed ~0.8s
  subtitle: count = 20, observed ~0.6s
  video:    count = 0 (no samples yet)

Remaining calculation:
  Each pending video falls back to Empirical Prior = 45,000ms
  30 pending videos * 45,000ms = 1,350,000ms (22m 30s)

Formatted label (10m-59m whole-minute rounding):
  ~23m left
```

Even though 100 fast files finished first, the countdown stays realistic instead of collapsing to a few seconds or minutes.

### Outlier video clamping

Suppose two videos have already completed at 40s each (`count = 2`, `mean = 40s`, `ewma = 40s`). The third video hits a slow CDN edge and takes 300s.

```text
Raw completion duration: 300,000ms
Winsorization bounds:    [0.25 * 40,000, 3 * 40,000] = [10,000ms, 120,000ms]
Clamped sample:          120,000ms

Updated stats:
  count = 3
  mean  = (80,000 + 120,000) / 3 = 66,667ms
  ewma  = 0.2 * 120,000 + 0.8 * 40,000 = 56,000ms
  observed = 0.65 * 66,667 + 0.35 * 56,000 = 62,933ms

Bayesian Shrinkage (prior = 45,000ms, PRIOR_WEIGHT = 1):
  kindDuration = (45,000 + 3 * 62,933) / 4 = 58,450ms
```

The single 300s spike moves the per-video estimate from 40s to ~58s instead of distorting every remaining video to 127s. Asymmetric smoothing (`tau_up = 20s`) then eases the displayed countdown upward instead of jumping all at once.

### Network stall during an active video

Suppose the last sample at `t = 100s` estimated `lastEstimateMs = 90,000ms`. The network stalls with no new progress events until `t = 140s`.

```text
At t = 105s (5s elapsed):  decay = 5,000ms  -> 85,000ms (~1m 25s left)
At t = 115s (15s elapsed): decay = 15,000ms -> 75,000ms (~1m 15s left)
At t = 140s (40s elapsed): decay = min(15,000, 40,000) = 15,000ms -> 75,000ms
```

Because the stall gap exceeds `MAX_IDLE_GAP_MS` (30s), when progress finally resumes at `t = 140s`, `effectiveDeltaMs` is `0ms` so the stalled interval never inflates `activeClockMs` or the video's recorded completion duration.

## Where the code lives

| File                                    | Responsibility                                                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `src/lib/downloads/track-eta-model.ts`  | Empirical priors, winsorization, Bayesian shrinkage, blended mean/EWMA, in-flight blending, and asymmetric smoothing |
| `src/lib/downloads/track-eta.ts`        | Immutable ETA state, active-only clock, sample recording, and stall-capped live countdown queries                    |
| `src/lib/downloads/track-eta-format.ts` | Progressive rounding into compact labels (`~45s left`, `~3m 15s left`, `~23m left`, `~1h 05m left`)                  |
| `src/app/track-progress.ts`             | Connects download progress events and the 1-second UI ticker to the Track progress bar and run controls              |

See [Download and resume](download-and-resume.md) for the surrounding download lifecycle and [Testing and quality](testing-and-quality.md) for the ETA unit tests in `src/lib/downloads/track-eta.test.ts`.
