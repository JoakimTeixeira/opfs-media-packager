# Design guidelines

Keep page reading, Track scanning, and downloads understandable as they change. The [architecture guide](architecture.md) shows how extension parts communicate. Each guideline below includes a worked example or links directly to the topic guide that owns it.

## Keep calculations separate from browser actions

Keep browser actions with the page or coordinator that performs them, and put a calculation in a shared function when it can take explicit inputs and return a result on its own. For example, the Track page reads the saved **Parallel segments** setting, while `clampConcurrency` applies the allowed range.

The snippet shows the Track page reading a numeric preference, checking it through the shared rule, then putting the result into the text-valued dropdown. The `HTMLSelectElement` annotation tells TypeScript (the language and type checker used by this extension) what kind of browser control the page expects. The null check handles the separate case where the dropdown is missing.

```typescript
import { clampConcurrency } from "../src/lib/downloads/segments.ts";

const concurrencyDropdown = document.querySelector<HTMLSelectElement>(
  "#segment-concurrency",
);

if (!concurrencyDropdown) throw new Error("Missing concurrency dropdown");

const savedConcurrency = 12;
const allowedConcurrency = clampConcurrency(savedConcurrency);
concurrencyDropdown.value = String(allowedConcurrency);
```

Here, the shared rule changes 12 to its maximum of 10, and the page selects the dropdown option with the text `10`. If the saved number is not finite, the rule returns its default value of 3. A unit test (a test of one calculation by itself) can check these number rules without opening the page, while a browser test can check the selected dropdown option.

## Start Track scans from the signed-in page

Start a scan by reading the information already available from the signed-in Track page. If the site's page code must run before it exposes the Topic list, load a hidden page frame. Use a minimized browser window only when the site needs a top-level page to provide that information.

Space requests so the media host has time to respond, and wait for the duration in its `Retry-After` header when the header is present. A repeated 429 response means the host is still receiving too many requests, so stop the scan and keep the Topics already found. Scanning can still show those Topics, while a failed video segment can prevent the video from being packaged.

The [Track scan example](track-scan.md#example-a-fallback-finds-the-remaining-topic) shows a Topic that appears only after the hidden frame runs the page code. The [host-limit example](track-scan.md#respect-host-limits) shows the scanner waiting after status 429, retrying once, then stopping when the host still refuses requests.

## Give each Topic result one queue action

Represent each Topic result as `completed`, `cancelled`, or `failed`, and give a failure a reason such as a broken resource, denied access, a host rate limit, or an FFmpeg packaging failure. The queue uses that result to decide what happens next: keep a cancelled Topic available for resume, record an isolated broken resource and continue, or pause when a host limit or packaging failure prevents later Topics from downloading.

The first example is deliberately incorrect. It marks every rejected download as complete, including a cancellation. The declarations identify `downloadTopic` as the Topic download operation and `markCompleted` as the queue update that records success.

```typescript
interface Topic {
  title: string;
}

declare function downloadTopic(topic: Topic): Promise<void>;
declare function markCompleted(topic: Topic): void;

async function downloadAndRecord(topic: Topic): Promise<void> {
  try {
    await downloadTopic(topic);
  } catch {
    markCompleted(topic);
  }
}
```

The next example maps each outcome to the queue action that preserves the correct resume state.

```typescript
type TopicOutcome = "completed" | "cancelled" | "failed";
type QueueAction = "mark-complete" | "keep-unfinished" | "apply-failure-policy";

function queueAction(outcome: TopicOutcome): QueueAction {
  if (outcome === "cancelled") return "keep-unfinished";
  if (outcome === "completed") return "mark-complete";

  return "apply-failure-policy";
}

queueAction("cancelled"); // "keep-unfinished"
```

For `cancelled`, the example returns `keep-unfinished`, leaving the Topic available for resume. The actual coordinator also decides whether an isolated failure can continue or whether a broader failure must pause the queue.

## Save verified video parts for resume

The Downloader groups consecutive HLS segments into temporary part files. It writes a checkpoint (a record of the closed files, their sizes, and the segments each contains) as each file is closed. When a download resumes, reuse the saved prefix only if its checkpoint matches the expected segment count and file sizes. If the checkpoint or a listed file is missing or does not match, discard those temporary files and start again from the first segment.

The [download and resume guide](download-and-resume.md#resuming-a-download) gives a five-segment example, explains which saved files can be reused, and shows the recovery flow.

If a download stops while a part file is being written, the Downloader tries to close that file and save its checkpoint. The write can fail, so resume may need to start from the last closed file or from the beginning. A stable resume key identifies the same video if its signed media address changes. Because that address can contain a token that grants access, keep it private.

## Keep Track preferences with Track progress

Save the selected quality, output format, subtitle choice, and unfinished Topics with the active Track download. Chrome session storage shares this in-progress information between extension pages during the current browser session. Keep preferences for future downloads in Chrome's local extension storage instead.

A hard-coded retry format ignores the saved Track choice:

```typescript
const retryFormat = "mp4";
```

Read the saved value through the shared preference rule so a selected Matroska (MKV) format survives a resume:

```typescript
import { outputFormatOrDefault } from "../src/lib/downloads/download-preferences.ts";

const savedPlan = { outputFormat: "mkv" };
const retryFormat = outputFormatOrDefault(savedPlan.outputFormat);
```

For this sample, `retryFormat` remains `mkv`. An unsupported saved value uses the default format, MP4.

## Select page readers from page structure

Use a page adapter (a reader for a known website layout) to choose which page structure to read from the URL path. Then check the page content before treating it as a Track or Topic, because a matching path alone does not prove that the expected information is present.

The [Track scan example](track-scan.md#read-different-page-structures) shows two fictional websites with the same Topic route. The route classifier selects the same scan path for both, then the coordinator validates the information the pages provide.

## Use the browser session without exposing credentials

Validate the sender and media address before requesting or saving content. When a request needs special browser permission, grant it only for the selected media address. Let Chrome manage the signed-in session so people do not need to copy credentials or temporary tokens that grant access to media.

The [architecture guide](architecture.md#security-boundaries) shows the sender and address checks before a temporary media permission is applied. The [security requirements](../SECURITY.md) list the controls at each boundary. A host can still refuse a request or expire a temporary token.

## Extend the owner of the behaviour

Put page interpretation in its page adapter. When adding a Topic result such as `failed`, update the list of allowed results and the queue action that handles it. Validate outside values when they enter the extension, then test the visible result or the boundary that makes the decision.

For example, a new `skipped` result needs an entry in `TopicOutcome`, a queue action in `queueAction`, and a test for whether the Topic remains available when the Track resumes. The [project map](project-map.md) identifies the code area that owns the behaviour, and [testing and quality](testing-and-quality.md) helps choose the right test scope.
