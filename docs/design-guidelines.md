# Design guidelines

Keep page reading, Track scanning, and downloads understandable as they change. The [architecture guide](architecture.md) shows how extension parts communicate. The [examples index](design-examples.md) gives a small example for each guideline.

## Keep calculations separate from browser actions

Keep browser actions with the page or coordinator that performs them, and put a calculation in a shared function when it can take explicit inputs and return a result on its own. For example, the Track page reads the saved **Parallel segments** setting, while `clampConcurrency` applies the allowed range. The [worked example](design-examples/reusable-rules.md) shows how the page converts the setting before passing it to the shared rule.

The shared rule can be checked with fixed numbers because it does not read Chrome or change the page. A separate browser test can check whether the page displays the validated setting correctly.

## Start Track scans from the signed-in page

Start a scan by reading the information already available from the signed-in Track page. If the site's page code must run before it exposes the Topic list, load a hidden page frame. Use a minimized browser window only when the site needs a top-level page to provide that information.

Space requests so the media host has time to respond, and wait for the duration in its `Retry-After` header when the header is present. A repeated 429 response means the host is still receiving too many requests, so stop the scan and keep the Topics already found. Scanning can still show those Topics, while a failed video segment can prevent the video from being packaged. See the [scan pacing example](design-examples/track-scan-pacing.md).

## Give each Topic result one queue action

Represent each Topic result as `completed`, `cancelled`, or `failed`, and give a failure a reason such as a broken resource, denied access, a host rate limit, or an FFmpeg packaging failure. The queue uses that result to decide what happens next: keep a cancelled Topic available for resume, record an isolated broken resource and continue, or pause when a host limit or packaging failure prevents later Topics from downloading.

Keeping those outcomes separate prevents cancellation, a broken file, and an expired sign-in session from triggering the same response. See the [queue outcome example](design-examples/track-queue-outcomes.md).

## Save verified video parts for resume

The downloader groups consecutive HLS segments into temporary part files. It writes a checkpoint (a record of the closed files, their sizes, and the segments each contains) as each file is closed. When a download resumes, reuse the saved prefix only if its checkpoint matches the expected segment count and file sizes. If the checkpoint or a listed file is missing or does not match, discard those temporary files and start again from the first segment.

If a download stops while a part file is being written, the downloader tries to close that file and save its checkpoint. The write can fail, so resume may need to start from the last closed file or from the beginning. A stable resume key identifies the same video if its signed media address changes. Because that address can contain a token that grants access, keep it private. See the [checkpoint example](design-examples/large-downloads-and-checkpoints.md).

## Keep Track preferences with Track progress

Save the selected quality, output format, subtitle choice, and unfinished Topics with the active Track download. Chrome session storage shares this in-progress information between extension pages during the current browser session. Keep preferences for future downloads in Chrome's local extension storage instead.

When someone resumes the Track, restore its unfinished Topic and download settings so the queue can continue. See the [preference example](design-examples/track-download-preferences.md) for how a saved format affects the resumed video.

## Select page readers from page structure

Use a page adapter (a reader for a known website layout) to choose which page structure to read from the URL path. Then check the page content before treating it as a Track or Topic, because a matching path alone does not prove that the expected information is present.

See the [page adapter example](design-examples/track-page-adapters.md).

## Use the browser session without exposing credentials

Validate the sender and media address before requesting or saving content. When a request needs special browser permission, grant it only for the selected media address. Let Chrome manage the signed-in session so people do not need to copy credentials or temporary tokens that grant access to media.

A host can still refuse a request or expire a temporary token, so see the [media access example](design-examples/media-access-and-credentials.md) and [security requirements](../SECURITY.md) for the checks at each boundary.

## Extend the owner of the behaviour

Put page interpretation in its page adapter. When adding a Topic result such as `failed`, update the list of allowed results and the queue action that handles it. Validate outside values when they enter the extension, then test the visible result or the boundary that makes the decision.

The [project map](project-map.md) identifies the responsible code area, and [testing and quality](testing-and-quality.md) helps choose the right test scope.
