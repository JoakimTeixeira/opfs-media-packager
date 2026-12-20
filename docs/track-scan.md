# Track scan

A Track scan finds the videos, subtitles, and companion documents available for each Topic. It begins with information already requested by the signed-in Track page, so Chrome can use the person's existing website session. A **media host** is the server that provides the page or media files.

## How the scan reads a Track

The scanner first reads data already available from the signed-in page, including its response to earlier requests. If some Topics are still missing, it loads the Track page in a hidden frame from the same website, which lets the site's page code run without opening a new visible tab. When the site blocks a frame or a Topic is on another site, the scanner opens a minimized Chrome window as a final method.

```mermaid
flowchart TD
  Start["Person selects Scan"] --> Page["Read Track information from the signed-in page"]
  Page --> Limited{"Did the host repeatedly limit requests?"}
  Limited -->|"Yes"| Stop["Stop the scan and keep Topics already found"]
  Limited -->|"No"| Missing{"Are any Topics still unresolved?"}
  Missing -->|"No"| Review["Show discovered Topics for review"]
  Missing -->|"Yes"| Frame["Load page in a hidden frame from the same website"]
  Frame --> More{"Are any Topics still unresolved?"}
  More -->|"No"| Review
  More -->|"Yes"| Window["Use a minimized Chrome window if framing is blocked or the Topic is on another site"]
  Window --> Review
```

_Figure: The scanner reads the signed-in page first, then uses a hidden frame from the same website or a minimized Chrome window when Topics remain unresolved._

The hidden frame reuses the open page's sign-in session. The minimized window is used only when framing cannot reach the Topic, and the scan keeps Topics found by earlier methods either way.

## Example: a fallback finds the remaining Topic

Consider a fictional **Product workshop** Track with a **Planning** Section. The signed-in page exposes two Topics in its initial details, while page code has not yet loaded the final Topic. The scanner uses a hidden frame from the same website to read that missing page information.

```text
Initial page details:
  Track: Product workshop
  Section: Planning
  Topics: Set a goal, Choose a format

Hidden frame from the same website:
  Finds: Review the plan

Track scan result:
  Topics: Set a goal, Choose a format, Review the plan
  Each Topic appears once for review
```

This example shows the fallback adding the missing Topic to the scan result while preserving the two Topics already found. The text is an illustrative scan trace, not a website response format.

## Respect host limits

A media host can rate-limit a scan, meaning it asks the extension to slow down or stop sending requests. The scanner spaces out requests and observes the `Retry-After` response header when the host provides one. This header says how long to wait before retrying the request.

Hypertext Transfer Protocol (HTTP) status code 429 means the host received too many requests. The scanner retries after the required wait, and if the host returns another 429, it stops while keeping Topics already found. Status code 503 means the service is temporarily unavailable, so the scan may also stop if the host cannot continue serving requests.

The sequence gives a concrete case: the host returns 429, the scanner waits, then retries once. When the second response is also 429, the scan stops and keeps the Topics already found.

```mermaid
sequenceDiagram
  actor Person as Person using Chrome
  participant Scanner as Track scanner
  participant Host as Media host
  Person->>Scanner: Start scanning the Track
  Scanner->>Host: Request Topic information
  Host-->>Scanner: Return status 429 and optional Retry-After wait
  Note over Scanner: Wait before retrying
  Scanner->>Host: Retry the request
  Host-->>Scanner: Return status 429 again
  Scanner-->>Person: Report that scanning stopped
```

_Figure: The scanner waits after the first status 429, retries once, then reports that scanning stopped when the host returns 429 again._

Scan requests and video segment downloads use separate retry rules because their failures have different consequences. A scan can still display Topics discovered before a host limit, while a missing segment can prevent the Downloader from packaging a video. The [design guidelines](design-guidelines.md) explain how these different failures affect the queue.

## Read different page structures

A page adapter is a reader chosen from the path in a page's secure web address. For example, two supported websites may use the same `/c/.../sections/.../lessons/...` Topic route even though their domain names differ. The classifier selects a route family, then the background coordinator follows the matching scan path and validates the information the page provides. A matching path alone does not prove that the expected content loaded.

### Example: the same route on two websites

The diagram shows route classification followed by scan validation. It does not claim that matching a route is enough to accept the page content.

```mermaid
flowchart TD
  Address["Secure page address"] --> Classify["Classify its path pattern"]
  Classify --> Family{"Which supported route family matches?"}
  Family -->|"/courses/ path"| Api["API Track route"]
  Family -->|"/c/.../sections/.../lessons/... path"| Sidebar["Sidebar Track route"]
  Family -->|"No supported path"| Reject["Do not start a Track scan"]
  Api --> Scan["Background coordinator follows the matching scan path"]
  Sidebar --> Scan
  Scan --> Details["Read Track, Topic, and resource details"]
  Details --> Validate["Validate page sender and resource details"]
  Validate --> Results["Add valid Topics and resources to scan results"]
```

_Figure: The route family guides scan handling, while sender and resource checks determine which discovered Topics enter the results._

The `trackAdapterId` function returns a route-family name for a supported secure address. It returns `api-track` for a `/courses/` route, `sidebar-track` for supported `/c/...` routes, and `null` for an unrelated page.

```typescript
import { trackAdapterId } from "../src/lib/track/track-adapters.ts";

const firstPage = "https://learning.example/c/program/sections/one/lessons/two";
const secondPage = "https://classes.example/c/program/sections/one/lessons/two";
const unrelatedPage = "https://learning.example/about";

trackAdapterId(firstPage); // "sidebar-track"
trackAdapterId(secondPage); // "sidebar-track"
trackAdapterId(unrelatedPage); // null
```

Both fictional sites select the same route family because their path structure matches. The scan still checks actual Track and Topic details before using them. The [project map](project-map.md) shows which extension area owns page reading and Track display.

## Embedded players, drafts, and companion counts

- **Draft filtering and continuation Topics:** The scanner skips draft Sections and draft Topics so unfinished site entries do not enter scan results. Text-only continuation Topics remain in the results when explanatory prose stays after cross-Track links are removed.
- **Supplementary links:** When a Topic links to a supplementary video page, the scanner tries to resolve it during the initial headless pass and caches results per address to avoid duplicate requests.
- **Embedded video players:** For embedded players, the scanner prefers a direct numeric player address over a non-numeric share slug. Player requests are paced and retried after transient errors or HTTP `429`, `502`, `503`, and `504` responses, honoring `Retry-After` when provided. Concurrent workers track active request-authorization rule slots so one worker cannot overwrite or remove another worker's rule.
- **Companion file counts:** Attached `.ppt` and `.pptx` presentations count in the **Slides** column alongside web slide decks. Attached `.docx`, `.xlsx`, and other non-image, non-PDF, non-Markdown files count in **Other files**.

See [Embedded players and manifest refresh](embedded-players-and-refresh.md) for the full resolution diagram, pacing and rule-slot details, and a worked outline trace.
