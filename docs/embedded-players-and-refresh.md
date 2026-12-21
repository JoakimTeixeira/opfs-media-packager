# Embedded players and manifest refresh

Learning websites rarely host video files directly on the same server as their Topic pages. Instead, a page often embeds a video player from a separate video host inside an `<iframe>` (a window showing another website inside the page). The video host then hands out a **signed URL**, which works like a temporary concert ticket: it lets Chrome fetch the video chunks for a few hours, then expires.

Videos are commonly delivered through **Hypertext Transfer Protocol Live Streaming (HLS)**, which splits a video into short downloadable chunks listed in a text index file called a manifest. For a short beginner explanation, read [Cloudflare: What is HTTP Live Streaming?](https://www.cloudflare.com/learning/video/what-is-http-live-streaming/).

This guide explains three everyday problems that happen with embedded players and temporary tickets, and how the extension prevents silent missing videos and broken resumes.

## Part 1: finding embedded videos reliably during scans

Earlier Track scans sometimes treated a Topic with a valid video as a documents-only entry because of three traps:

### Trap 1: readable share slug vs. numeric video ID

Some pages list a human-readable **share slug** (a text path such as `/team-name/talk-title`) alongside an embedded frame carrying a direct **numeric player ID** (such as `/video/987654321`). Trusting the slug blindly dropped the video when the player expected a number.

Illustrative embed payload with both forms:

```json
{
  "title": "Architecture walkthrough",
  "content": "https://player.example/team-name/architecture-walkthrough",
  "html": "<iframe src=\"https://player.example/video/987654321\"></iframe>"
}
```

When both a content link and an embedded frame exist, the scanner prefers the stronger address:

1. Use whichever address is present if there is only one.
2. Prefer an Iframely wrapper (a helper service that returns an `<iframe>`) over a generic share link.
3. Prefer a player address carrying a secret access code in the URL (such as `?h=abc123`) when the other link lacks it, because that code unlocks private videos.
4. Prefer a numeric player path over a non-numeric share slug.

### Trap 2: burst rate limits

When a scan fetches many embedded player pages at once, the video host may push back with Hypertext Transfer Protocol (HTTP) status `429` (Too Many Requests) or temporary `502`/`503`/`504` errors. Without pacing and retries, failed player fetches silently turned video Topics into zero-video rows.

A typical paced recovery looks like this (illustrative trace):

```text
Request 1 (Topic 1.1) -> HTTP 200 OK
  (wait brief spacing gap before next request)
Request 2 (Topic 1.2) -> HTTP 429 Too Many Requests
                         Header: Retry-After: 2
  (wait 2 seconds AND push shared schedule forward so sibling workers wait too)
Retry     (Topic 1.2) -> HTTP 200 OK
```

See [MDN: Retry-After header](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Retry-After) for how servers tell clients how long to pause. Up to 3 attempts run on transient errors or `429`/`502`/`503`/`504`.

### Trap 3: colliding temporary header rules

Browsers stop JavaScript `fetch()` from setting the `Referer` header (the header telling a video server which webpage requested the video) directly, so the extension installs a short-lived [Chrome: declarativeNetRequest API](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest) (DNR) session rule for each protected player request. See [Extension messaging and security boundaries](extension-messaging-and-security.md) for why DNR session rules are used. When parallel workers shared rule slots carelessly, one worker could delete another worker's rule mid-request. Each worker now reserves an exclusive slot from an in-use set and frees it when the request finishes.

```mermaid
flowchart TD
  Embed["Topic embed payload"] --> Pick["Pick best URL (numeric ID or privacy hash)"]
  Pick --> Slot["Reserve unused temporary DNR rule slot"]
  Slot --> Pace["Wait for shared spacing gap"]
  Pace --> Fetch["Fetch embedded player page"]
  Fetch --> Check{"Succeeded?"}
  Check -->|"Yes"| Stream["Extract playable stream address"]
  Check -->|"429, 502, 503, 504, or network error"| Retry{"Attempts left?"}
  Retry -->|"Yes"| Wait["Honor Retry-After and delay shared schedule"]
  Wait --> Pace
  Retry -->|"No"| Free["Remove temporary rule and free slot"]
  Stream --> Free
```

_Figure: Embedded player resolution picks the strongest player address, reserves an exclusive header-rule slot, paces requests, retries transient failures, and always frees the rule slot._

## Part 2: keeping Track outlines clean

Track scanning escalates gently across three tiers so it stays fast and avoids opening unnecessary windows:

| Tier   | How it reads the page                                               | When it is used                                                   |
| ------ | ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Tier 1 | Background HTTP requests (without opening a visible browser window) | First attempt for every Topic and cached supplementary link       |
| Tier 2 | Hidden frame on the same website                                    | When site code must run before Topic details appear               |
| Tier 3 | Minimized Chrome window                                             | Last resort when framing is blocked or a Topic is on another site |

Outline building also applies four rules so scan counts match what a learner actually sees:

```text
Fictional Track: "Systems workshop"
  Section 1: "Foundations" (published)
    Topic 1.1: "Overview" (video + slides.pptx + notes.docx)
      -> Kept. Counted as 1 Video, 1 Slide deck (.pptx), 1 Other file (.docx).
    Topic 1.2: "Recap" (helpful text + link to another Track)
      -> Cross-Track link removed. Topic stays because helpful text remains.
    Topic 1.3: "See Track B" (only a link to another Track, zero text)
      -> Dropped so empty pointer links do not clutter the Track.
    Topic 1.4: "Coming soon" (draft)
      -> Skipped.
  Section 2: "Bonus" (draft)
    -> Entire Section skipped.
```

Repeated supplementary links inside a Track are cached per address during Tier 1 so the scanner does not fetch the same linked page twice.

## Refreshing expiring signed manifests

Suppose you scan a 30-video Track in the morning, pause halfway, and click resume that evening. The temporary ticket inside each remaining HLS manifest URL (such as `/exp=1700000000~acl=...`, where `1700000000` is a Unix timestamp counting seconds since 1970, or `?expires=...`) has expired, so the server replies HTTP `403` (Forbidden) or `410` (Gone).

Before starting a queued video (proactive check) or right after a fetch failure (reactive check), the extension checks whether the signed URL has expired or sits within a 60-second safety buffer. When it needs a fresh ticket, it escalates in order:

1. Ask the saved embedded player address for a fresh stream.
2. Read the original Topic page for an updated embed or HLS link.
3. Run a single-Topic re-scan through the same scan tiers (hidden same-origin frame, then minimized window), falling back to the saved Track starting link if the Topic's own link no longer resolves.

If a proactively refreshed link still fails during download, the queue gets one more reactive retry that jumps straight to the single-Topic re-scan. Every refreshed link (primary and extra videos) is written back to the active Track plan so resuming later starts from fresh URLs without resetting any completed Topics.

```mermaid
sequenceDiagram
  actor Person as Person using Chrome
  participant Queue as Track download queue
  participant Host as Player or Track host
  Person->>Queue: Resume Track download
  Queue->>Queue: Spot expired or soon-to-expire signed URL (60s buffer)
  alt Saved embed URL still works
    Queue->>Host: Request fresh stream from embedded player
    Host-->>Queue: Fresh signed manifest URL
  else Original Topic page provides a link
    Queue->>Host: Read original Topic page for updated stream link
    Host-->>Queue: Updated signed manifest URL
  else Lightweight refresh fails
    Queue->>Host: Re-scan Topic (frame then minimized window, Track link fallback)
    Host-->>Queue: Refreshed signed manifest URL
  end
  Queue->>Queue: Save fresh URL for this video on the active Track plan
  Queue-->>Person: Continue download with completed Topics preserved
```

_Figure: Resuming a Track replaces expired signed manifest URLs in place by escalating from the embedded player to the Topic page to a single-Topic re-scan (with the Track link as fallback), saving refreshed links back to the plan._

While a Track download run is active, download controls stay locked so a second run cannot race the queue. When the run ends, the countdown clears and the first failure reason appears in the summary.

**Next in onboarding:** [Companion documents and Markdown export](companion-documents.md). See also [Track scan](track-scan.md) for the broader scan flow and [Project map](project-map.md) when you are ready to browse the code.
