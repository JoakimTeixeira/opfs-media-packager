# Embedded players and manifest refresh

This guide covers two reliability mechanisms that prevent silent missing videos and broken Track resumes: resolving embedded video players cleanly during Track scans, and refreshing expiring signed manifests before or during Track downloads.

## Embedded video player resolution during scans

Earlier scans could downgrade a Topic with a valid video into a documents-only row because of three separate failures:

1. **Non-numeric share slugs:** Some Topics set `featured_media_embed.content` to a non-numeric share link (such as `https://player.example/user123/talk-title`) while `featured_media_embed.html` already contained a direct numeric iframe (`https://player.example/video/987654321`). Preferring `content` blindly dropped the video when player normalization required a numeric ID.
2. **Burst HTTP rate limits:** Fetching many embedded player pages concurrently triggered HTTP `429` (Too Many Requests) or transient `502`/`503`/`504` errors. When a fetch failed without pacing or retry, the Topic silently ended up with zero videos.
3. **Concurrent rule-slot collisions:** Fetching protected embed players installs a temporary `declarativeNetRequest` (DNR) session rule so the request carries the right authorization headers. Assigning rule IDs with simple modulo arithmetic let concurrent workers overwrite or delete each other's active rules.

```mermaid
flowchart TD
  Payload["Topic featured_media_embed payload"] --> Select["selectPreferredEmbedUrl: prefer numeric player iframe or hash-bearing URL"]
  Select --> Slot["acquireRuleSlot: reserve unused DNR rule slot from Set"]
  Slot --> Pace["Wait for 250ms minimum fetch spacing"]
  Pace --> Fetch["Fetch embedded player HTML (no-store, credentials omitted)"]
  Fetch --> Ok{"HTTP ok?"}
  Ok -->|"Yes"| Extract["Normalize finalUrl and extract stream"]
  Ok -->|"429, 502, 503, 504, or network error"| Retry{"Attempt < 3?"}
  Retry -->|"Yes"| Backoff["Honor Retry-After (500ms-10s) and push schedule forward"]
  Backoff --> Pace
  Retry -->|"No"| Release["Remove temporary DNR rule and release slot"]
  Extract --> Release
```

_Figure: Embedded player resolution selects a canonical player URL, reserves an exclusive DNR rule slot, paces requests, retries transient failures honoring `Retry-After`, and releases the rule slot in `finally`._

### URL selection priority

In `src/lib/materials/topic-embedded-video.ts`, `selectPreferredEmbedUrl(contentUrl, iframeUrl)` resolves conflicts in a deliberate order:

- If only one URL exists, use it.
- If `iframeUrl` is an Iframely wrapper and `contentUrl` is a Vimeo `/share/` URL, prefer `iframeUrl`.
- If `iframeUrl` is a `player.vimeo.com` URL carrying an `?h=` privacy hash and `contentUrl` lacks one, prefer `iframeUrl` so access is preserved.
- If `iframeUrl` is a numeric `player.vimeo.com/video/<id>` URL and `contentUrl` is not numeric (for example, a custom share slug), prefer `iframeUrl`.
- Otherwise keep `contentUrl`.

### Pacing, retry backoff, and rule slots

`src/background/embed-player-fetch.ts` coordinates concurrent fetches through a shared schedule (`createEmbedFetchSchedule`, defaulting to `250ms` minimum spacing):

- Each request claims the next time slot before calling `fetch`, keeping concurrent workers from hitting the player host in a single burst.
- Up to 3 attempts run on network errors or HTTP `429`, `502`, `503`, and `504`.
- `Retry-After` headers (either delay seconds or HTTP dates) are clamped to `[500ms, 10s]`; without a header, backoff falls back to `1s * attempt`.
- The retry delay also pushes `schedule.state.nextSlotAt` forward so sibling workers do not immediately hit the same rate limit.

In `src/background/track-tab-probe-results.ts`, `acquireRuleSlot` searches indices `0..inspectConcurrency - 1` for one not currently in `inUseRuleSlots: Set<number>`, adds the chosen slot to the set, and lets the worker release it when the fetch finishes. Only when every slot is occupied does it fall back to the rotating counter.

## Drafts, continuation Topics, supplementary links, and slide counts

The Track outline builder and view counters apply four rules so scan results match what a learner actually sees in a Track:

```text
Fictional Track outline: "Systems workshop"
  Section 1: "Foundations" (published)
    Topic 1.1: "Overview" (published, video + slides.pptx + notes.docx)
      -> Kept. Counted as 1 Video, 1 Slide deck (.pptx), 1 Other file (.docx).
    Topic 1.2: "Recap notes" (published, explanatory prose + link to another Track)
      -> Cross-Track link removed; Topic stays because prose remains.
    Topic 1.3: "See Track B" (published, only a cross-Track link, no prose)
      -> Dropped as a pure cross-Track link stub.
    Topic 1.4: "Unpublished draft" (status === "draft")
      -> Skipped during outline parsing.
  Section 2: "Bonus" (status === "draft")
    -> Entire Section skipped.
```

- **Draft filtering:** Draft Sections and draft Topics (`status === "draft"`) are excluded in `src/page-track-probe/space-section-outline.ts` so unfinished entries never appear in scan counts.
- **Continuation Topics:** Text-only Topics that mix explanatory prose with links to another Track keep the Topic and its prose after removing the cross-Track link, avoiding broken reading sequences.
- **Supplementary links:** When a Topic links to an external video page, Tier 1 (`src/page-track-probe/linked-page-resolver.ts`) resolves it headlessly and caches results per URL so repeated links across Topics do not re-fetch.
- **Companion file counts:** In `src/track-view.ts`, `topicResourceCounts` counts `.pptx` attachments under the **Slide decks** (`Slides`) column alongside web slide decks, while `.docx`, `.xlsx`, and other non-Markdown, non-PDF, non-image attachments count under **Other files** (`File`).

## Refreshing expiring signed manifests

Media hosts frequently sign HLS manifest URLs with short-lived expiry tokens, such as Akamai/Vimeo `/exp=1700000000~acl=...` path tokens or `exp`/`expires`/`Expires` query parameters. Pausing a Track download and resuming it hours later fails with HTTP `403` or `410` if the Downloader reuses the stale URL from the original scan.

`src/lib/media/manifest-expiry.ts` detects expired or soon-to-expire manifests with a 60-second safety buffer (`DEFAULT_EXPIRY_BUFFER_SECONDS = 60`). Both proactive checks (before starting a queued video) and reactive checks (after a fetch error) refresh the stream without discarding completed Topic progress.

```mermaid
sequenceDiagram
  actor Person as Person using Chrome
  participant Queue as Track download queue
  participant Expiry as manifest-expiry.ts
  participant Refresh as source-stream-refresh.ts
  participant Host as Player or Track host
  Person->>Queue: Resume Track download
  Queue->>Expiry: Check video URL and quality option URLs (60s buffer)
  Expiry-->>Queue: Expiring or expired
  Queue->>Refresh: Send refresh-embed-stream (embedUrl, sourceUrl)
  alt Preserved embedUrl works
    Refresh->>Host: Resolve fresh stream from embedUrl
    Host-->>Refresh: Fresh signed manifest URL
  else embedUrl missing or failed
    Refresh->>Host: Fetch sourceUrl HTML and Topic API payload
    Host-->>Refresh: Nested embed or direct HLS URL
  end
  Refresh-->>Queue: Return updated stream details
  Queue->>Queue: Replace queued Topic manifest URL in plan
  Queue-->>Person: Continue download keeping completed Topics intact
```

_Figure: Resuming a Track detects expiring signed manifests proactively (or after failure), re-resolves a fresh manifest via `embedUrl` first or `sourceUrl` fallback, and updates the queued Topic in place without resetting completed Topics._

### Active-run controls and failure reporting

While a Track run is active (`trackRunActive`), download controls stay locked so a second run cannot race the active queue or mutate the plan mid-flight. When the run completes or stops, the countdown clears immediately and any first failure detail surfaces in the Track download summary.

## Where the code lives

| File                                            | Responsibility                                                                                       |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `src/lib/materials/topic-embedded-video.ts`     | `selectPreferredEmbedUrl`, YouTube normalization, and embedded video Markdown insertion              |
| `src/background/embed-player-fetch.ts`          | Shared 250ms pacing schedule, 3-attempt retry on `429`/`502`/`503`/`504`, and `Retry-After` handling |
| `src/background/track-tab-probe-results.ts`     | `acquireRuleSlot` non-overlapping DNR rule slot tracking for concurrent scan workers                 |
| `src/page-track-probe/space-section-outline.ts` | Outline parsing and draft Section/Topic filtering                                                    |
| `src/page-track-probe/linked-page-resolver.ts`  | Tier 1 headless supplementary link resolution with per-URL caching                                   |
| `src/track-view.ts`                             | `topicResourceCounts` classifying `.pptx` as `Slides` and other attachments as `File`                |
| `src/lib/media/manifest-expiry.ts`              | Parses path `exp=` and query `exp`/`expires`/`Expires` Unix timestamps with a 60s buffer             |
| `src/app/embed-stream-refresh.ts`               | Proactive expiry check, `refresh-embed-stream` messaging, and in-place plan update                   |
| `src/background/source-stream-refresh.ts`       | `embedUrl`-first refresh with `sourceUrl` HTML and internal Topic API fallback                       |

See [Track scan](track-scan.md) for the overall scan strategy and [Download and resume](download-and-resume.md) for checkpoint reuse and queue packaging.
