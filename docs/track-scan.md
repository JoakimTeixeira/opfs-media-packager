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
  Missing -->|"Yes"| Frame["Load page in a hidden frame on the same site"]
  Frame --> More{"Are any Topics still unresolved?"}
  More -->|"No"| Review
  More -->|"Yes"| Window["Use a minimized Chrome window if framing is blocked or the Topic is on another site"]
  Window --> Review
```

_Figure: The scanner reads the signed-in page first, then uses a hidden frame from the same website or a minimized Chrome window when Topics remain unresolved._

The hidden frame reuses the open page's sign-in session. The minimized window is used only when framing cannot reach the Topic, and the scan keeps Topics found by earlier methods either way.

## Example: a fallback finds the remaining Topic

Consider a fictional **Product workshop** Track with a **Planning** Section. The signed-in page exposes two Topics in its initial details, while page code has not yet loaded the final Topic. The scanner uses a hidden same-site frame to read that missing page information.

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

Scan requests and video segment downloads use separate retry rules because their failures have different consequences. A scan can still display Topics discovered before a host limit, while a missing segment can prevent the Downloader from packaging a video. See the [scan guidance](design-guidelines.md#start-track-scans-from-the-signed-in-page) and the [pacing example](design-examples/track-scan-pacing.md).

## Read different page structures

A page adapter is a reader chosen from the path in a page's web address. For example, a path containing `/c/.../sections/.../lessons/...` matches the Topic page pattern on supported sites, even when the sites use different domain names. The selected reader then checks that the page actually contains the expected Track and Topic information, because a matching path alone is not enough.

The [adapter example](design-examples/track-page-adapters.md) shows two fictional web addresses selecting the same reader. The [project map](project-map.md) shows which extension area owns page reading and Track display.
