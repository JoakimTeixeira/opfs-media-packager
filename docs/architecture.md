# Architecture

OPFS Media Packager reads supported pages, finds videos and companion files, and saves the selected content. When a request needs website access, Chrome keeps the person's sign-in session and makes it available to the extension. Chrome also runs the extension, stores temporary video parts, and saves finished files.

## The extension and its environment

The API Track adapter can read captions from Bunny's rendered video player
(`player.mediadelivery.net`) when the media manifest is hosted on
`b-cdn.net`. The sidebar Track adapter keeps its existing discovery behavior.

Chrome runs the background coordinator as a **service worker**, a browser-managed program that can stop between events and start again when a message arrives. The coordinator receives each request from the extension pages, then schedules the scan or download work.

Page readers inspect the open site, while extension pages show the popup, Track table, and download progress. When a reader finds page details, it reports them to the background coordinator. The coordinator checks the message sender and its contents before using them. It does not receive the person's sign-in credentials. Chrome keeps those credentials in the browser session and uses them when a media host requires a signed-in request.

```mermaid
flowchart TD
  Person["Person"]
  subgraph Device["Person's computer"]
    subgraph Browser["Chrome browser"]
      Site["Signed-in source page"]
      subgraph Extension["OPFS Media Packager extension"]
        Reader["Page readers"]
        Coordinator["Background coordinator"]
      Pages["Popup and Track pages"]
      Downloader["Downloader page"]
      end
      Storage["Private extension storage"]
      Downloads["Chrome Downloads"]
    end
    Folder["Downloads folder"]
  end
  Host["Media host"]
  Person -->|"Opens"| Site
  Person -->|"Uses"| Pages
  Person -->|"Uses"| Downloader
  Site -->|"Page content"| Reader
  Reader -->|"Reported page details"| Coordinator
  Pages <-->|"Requests and replies"| Coordinator
  Downloader <-->|"Requests and replies"| Coordinator
  Coordinator -->|"Track information requests"| Host
  Downloader -->|"Video and document requests"| Host
  Downloader -->|"Temporary parts and checkpoints"| Storage
  Downloader -->|"Save completed files"| Downloads
  Downloads -->|"Writes finished file"| Folder
```

_Figure: The diagram places the extension inside Chrome and shows how page details, scan requests, media files, temporary storage, and saved downloads move between the person, extension, browser, and media host._

Chrome manages private extension storage on the computer, while the Downloads folder is where the operating system makes finished files visible. The extension stores temporary video parts there so it does not have to keep the entire download in memory. If private storage is unavailable, it can use temporary browser memory, although memory is less suitable for large videos.

## How the code divides work

Many shared functions calculate results from their inputs without reading Chrome or changing a page. A function with this property is called **pure**, because the same inputs produce the same result. Sending a browser message or writing a file is a **side effect** that changes something outside the returned value. Keeping calculations separate from those actions makes the rules easier to test and the browser work easier to follow.

This separation is not complete: some shared modules also call Chrome functions or make network requests, so their responsibilities must be reviewed individually.

| Design idea          | How the extension uses it                                                                                                 | Why it matters                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Page adapter         | Route classification identifies a supported page pattern, then scan handling reads and validates Track and Topic details. | Changes for one route family can stay within its scan path.                     |
| Boundary validation  | The extension checks page messages and media addresses before storage or downloads use them.                              | A page cannot be trusted to send safe values.                                   |
| Ordered scan updates | Scan tasks running at the same time send results through one ordered update queue.                                        | One task cannot overwrite another task's Topic list.                            |
| Explicit outcomes    | A Topic reports `completed`, `cancelled`, or `failed`. The queue applies a rule for each result.                          | Cancellation and failure preserve the correct resume state.                     |
| Checkpoint           | A saved record of closed temporary files, their sizes, and the video segments each file contains.                         | A valid checkpoint lets an interrupted download continue from the next segment. |
| Controlled retries   | The scanner waits when a host returns a rate limit, then stops if the next request is still limited.                      | Topics found before the limit remain available for review.                      |

The code uses a **layered architecture**, which gives page reading, coordination, the user interface, and shared rules separate responsibilities. These layers are not completely isolated, however. Architecture checks inspect selected imports and browser page access, but they do not prove that every module is independent. The [testing and quality guide](testing-and-quality.md) explains what those checks cover.

## Where a video is saved

Hypertext Transfer Protocol (HTTP) Live Streaming (HLS) delivers video through manifests that describe quality options and ordered segments. The Downloader page fetches those segments and stores them in temporary files. FFmpeg, the bundled media program, copies the downloaded video and audio into the selected output file. This packaging step is called **remuxing**. Chrome Downloads then saves that file.

```mermaid
flowchart TD
  Start["Start a video download"] --> Read["Read saved progress, if available"]
  Read --> Fetch["Fetch missing video parts"]
  Fetch --> Ready{"Are all required parts available?"}
  Ready -->|"Yes"| Package["Package video and audio"]
  Ready -->|"No, stopped, or failed"| Keep["Keep verified parts when a checkpoint can be saved"]
  Package --> Saved{"Did Chrome save the output?"}
  Saved -->|"Yes"| Finish["Remove temporary files"]
  Saved -->|"No"| Report["Show that the file was not saved"]
```

_Figure: A video download resumes from saved progress, fetches missing parts, packages the complete streams, then either cleans up after a successful save or reports a save failure._

MPEG-4 Part 14 (MP4) and Matroska (MKV) are the supported output file formats. Remuxing copies the downloaded streams into one of these formats without compressing them again. The [download and resume guide](download-and-resume.md) explains how subtitles, saved files, and interrupted downloads fit into this flow.

## Track scanning and downloads

Track scanning finds Topics and their resources, then the download coordinator processes selected Topics in order. The [Track scan guide](track-scan.md) describes how the scanner reads pages and respects host limits, while the [design guidelines](design-guidelines.md) explain how the queue handles cancellation and failures.

For example, a scan can find three Topics in a Track. If someone selects two, the coordinator adds only those two to the queue and processes them in Track order.

## Security boundaries

Page content and messages can contain incorrect or unsafe values. The background coordinator checks the sender and message fields before the extension uses browser permissions, requests media, or saves a file. Chrome keeps the website's sign-in information in the browser, so the extension can use the current session without copying credentials or temporary access tokens into its messages.

| Boundary                              | Check                                                                                     | Further reading                                              |
| ------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Page to extension                     | Validate the message sender and each field before the extension uses browser permissions. | [Security requirements](../SECURITY.md)                      |
| Extension to media host               | Check the media address and allow only the selected media request.                        | [Security requirements](../SECURITY.md)                      |
| Temporary storage to resumed download | Verify saved progress and parts before reuse.                                             | [Resume example](download-and-resume.md#resuming-a-download) |

A media address can point to an unrelated server or contain a temporary access token. The coordinator checks the message sender and address before applying a temporary browser permission. When a host requires a signed-in request, Chrome supplies the current session. A **referrer** is the address of the page that initiated a request, and some media hosts require it too.

```mermaid
flowchart TD
  Page["Source page sends media details"] --> Sender["Check which page sent the message"]
  Sender --> Address["Validate the media web address"]
  Address --> Allowed{"Is this request allowed?"}
  Allowed -->|"No"| Reject["Reject the request"]
  Allowed -->|"Yes"| Permission["Apply temporary permission to the selected media request"]
  Permission --> Request["Use the signed-in session or required referrer"]
```

_Figure: The extension checks the page sender and media address before applying permission to one media request, then uses the browser session or required referrer when the host needs it._

The extension does not export cookies, small browser records that keep someone signed in, or access tokens, temporary values that grant access to media. A host can still reject a request or a temporary token can expire. The [security requirements](../SECURITY.md) describe the checks at each boundary, and [extension messaging and security boundaries](extension-messaging-and-security.md) walks through Chrome MV3 contexts, temporary header rules, and validation code.

The [project map](project-map.md) links these responsibilities to source code. The [glossary](ubiquitous-language.md) defines Track, Section, Topic, and media terms.
