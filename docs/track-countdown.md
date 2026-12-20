# Track countdown estimation

Predicting how long a Track download will take is harder than predicting one large ZIP file. A single Track mixes tiny text notes (under half a second each) with full videos (often 30 to 90 seconds each). This guide explains how the progress bar shows a calm, honest countdown such as `Track progress · 25% · ~24m left`.

## Problem 1: fast files hide slow videos

Imagine timing a grocery trip by counting items. If you buy 100 apples and then wait for 30 custom cakes, your average speed from the apples tricks you into thinking the cakes will take seconds.

A shared global download pace makes that exact mistake on a mixed Track:

```text
Shared global pace (bad):
  100 small files finish in 50s -> average speed = 0.5s per item
  30 videos remain              -> estimate drops to ~15s (or ~2m)
  First video starts (45s)      -> countdown climbs upward nonstop
  Next small file finishes      -> countdown suddenly crashes back down
```

### How we solve it

The estimator tracks each resource kind separately (videos, slide decks, diagrams, Portable Document Format or PDF files, documents, images, subtitles, and Markdown notes).

- **Empirical Priors:** Before any video finishes, videos start with a sensible default guess (about 45 seconds) instead of borrowing Markdown speed. Small notes and subtitles start under 1 second.
- **Bayesian Shrinkage:** Think of restaurant ratings. One 5-star review is weaker evidence than 500 reviews averaging 4.5 stars. Our estimator blends the starting default with completed downloads, giving the default the weight of one sample so real speeds take over gradually. For a short, math-free breakdown with baseball batting averages, read [Variance Explained: Empirical Bayes](https://varianceexplained.org/r/empirical_bayes_baseball/).

Example after 100 fast files finish and 0 videos have finished yet:

```text
Completed: 50 Markdown notes (~0.4s), 30 images (~0.8s), 20 subtitles (~0.6s)
Pending:   30 videos (no finished video yet)

Estimate:  30 videos * 45s default = 22m 30s
Displayed: ~23m left
```

## Problem 2: one slow outlier ruins every future estimate

Sometimes a single video hits a slow Content Delivery Network (CDN) edge server (a distant or busy delivery server) and takes 5 minutes while normal videos take 40 seconds. Deleting that video hides a real slowdown, while keeping the raw 5 minutes makes every remaining video look far too slow.

### How we solve it

- **Outlier Winsorization:** Instead of deleting an extreme duration, we cap it to a safe range (once two videos have finished, new durations are capped between 0.25x and 3x the average). Read [Statology: How to Winsorize Data](https://www.statology.org/how-to-winsorize-data/) for a short walkthrough.
- **Blended Mean/EWMA:** An **Exponentially Weighted Moving Average (EWMA)** (often called EMA in finance) acts like human memory, giving recent speeds more weight than older ones ([Investopedia: Exponential Moving Average](https://www.investopedia.com/terms/e/ema.asp)). We blend the long-run average (65%) with the moving average (35%) so the estimate stays steady while still noticing real speed changes.

Side-by-side comparison when two 40s videos are followed by one 300s spike:

| Approach                       | Value recorded for the 300s video | Resulting estimate per video                         |
| ------------------------------ | --------------------------------- | ---------------------------------------------------- |
| Raw average (no capping)       | 300s                              | `(40 + 40 + 300) / 3 = ~127s` (over 3x normal speed) |
| Winsorized + blended (current) | 120s (capped at 3 x 40s)          | ~58s (notices slowdown safely)                       |

## Problem 3: early ticks, laptop sleep, and Wi-Fi stalls

Even with good per-kind averages, three everyday events make a countdown jump wildly: extrapolating from 1% of a video, closing a laptop lid for 10 minutes, or losing Wi-Fi for 40 seconds.

### How we solve it

- **Active-Only Clock:** Any gap longer than 30 seconds between progress updates is treated as idle time and excluded from duration averages.
- **In-Flight Progress Blending:** Early in a video (under 25% done), live speed is noisy. We blend the live pace with the expected per-kind time until enough of the video has downloaded to trust it.
- **Time-Normalized Asymmetric Smoothing:** When updating the displayed estimate, we account for time already passed since the last update. Genuine speedups settle down within a few seconds, while sudden slowdowns rise gradually over roughly 20 seconds so a brief network hiccup does not cause panic spikes.
- **Stall Capping:** Between updates, the countdown ticks down once per second so the User Interface (UI) feels alive. If zero bytes arrive for more than 15 seconds, it holds steady instead of falsely counting down to `~1s left`.
- **Progressive Rounding:** Showing exact seconds on a 40-minute download creates distracting flicker. Larger estimates round to coarser steps.

40-second Wi-Fi drop timeline (starting from 90 seconds remaining):

| Time without new data | What the countdown shows | Why                                         |
| --------------------- | ------------------------ | ------------------------------------------- |
| 5 seconds             | `~1m 25s left`           | Ticks down normally between updates         |
| 15 seconds            | `~1m 15s left`           | Reaches the 15-second live decay cap        |
| 40 seconds            | `~1m 15s left`           | Holds steady until real bytes arrive again  |
| Download resumes      | Updated from active time | The paused gap does not inflate video speed |

Progressive rounding scale:

| Raw remaining time | Displayed label | Rounding rule                      |
| ------------------ | --------------- | ---------------------------------- |
| 47 seconds         | `~47s left`     | Exact seconds under 2 minutes      |
| 4 minutes 12 sec   | `~4m 15s left`  | Nearest 5-second step up to 10 min |
| 22 minutes 30 sec  | `~23m left`     | Whole minutes up to 1 hour         |
| 1 hour 15 minutes  | `~1h 15m left`  | Hours and minutes above 1 hour     |

## Full flow at a glance

```mermaid
flowchart TD
  Sample["Progress update arrives"] --> Clock["Advance active-only clock (ignore gaps over 30s)"]
  Clock --> Update["Cap extreme finished durations and update per-kind averages"]
  Update --> Sum["Sum remaining items (defaults for unseen kinds, blended pace for active item)"]
  Sum --> Smooth["Smooth estimate (faster downward, slower upward)"]
  Smooth --> Tick["Tick down 1s at a time (pause after 15s stall)"]
  Tick --> Round["Round progressively for display"]
```

_Figure: Every progress update tracks active time by resource kind, caps outliers, blends starting defaults with observed speeds, smooths jumps asymmetrically, and pauses during stalls._

## Core design choices

If you need to summarize this design in a review, three choices matter most:

- Separate statistics by resource kind so fast companion files cannot disguise slow videos.
- Protect averages with sensible defaults, outlier capping, and an active-only clock.
- Protect user trust with asymmetric smoothing, stall capping, and progressive rounding.

**Next in onboarding:** [Design guidelines](design-guidelines.md), then [Project map](project-map.md) when you are ready to browse the codebase. See also [Download and resume](download-and-resume.md) for how downloads run.
