# Download and resume

The Downloader fetches the video's ordered segments, groups them into temporary files, then asks FFmpeg to package the video and audio for Chrome to save. If a download stops early, a checkpoint can let the next attempt reuse the completed temporary files and fetch the remaining segments.

## From video parts to a saved file

Hypertext Transfer Protocol (HTTP) Live Streaming (HLS) splits a video into ordered segments, which are small pieces the extension can fetch separately. The Downloader groups consecutive segments into a temporary file called a **part**. It stores those files and their checkpoint in the Origin Private File System (OPFS), browser-managed storage for extension data. If OPFS is unavailable, the extension can use temporary browser memory, although that option may not support large downloads as well.

The next diagram connects the manifest terms in the [glossary](ubiquitous-language.md) to the media the Downloader packages. Some HLS sources provide quality choices through a master manifest. Other sources provide a media manifest directly.

```mermaid
flowchart TD
  Source["HLS source"] --> MasterChoice{"Does the source provide a master manifest?"}
  MasterChoice -->|"Yes"| Master["Master manifest lists quality choices"]
  Master --> Select["Choose a quality"]
  Select --> Media["Selected media manifest or manifests"]
  MasterChoice -->|"No"| Direct["Source is a media manifest"]
  Direct --> Media
  Media --> Segments["Manifest lists ordered media segments"]
  Segments --> Fetch["Downloader fetches the segments"]
  Fetch --> Package["FFmpeg packages the selected audio and video"]
```

_Figure: An HLS source may point directly to a media manifest or use a master manifest to offer quality choices before the Downloader fetches ordered media segments._

```mermaid
flowchart TD
  Start["Start or resume a video download"] --> Resume["Read the checkpoint and compare it with saved parts"]
  Resume --> Valid{"Does the checkpoint match the saved parts?"}
  Valid -->|"Yes"| Prefix["Reuse the saved part files"]
  Prefix --> Fetch["Fetch remaining segments"]
  Valid -->|"No"| Restart["Start again from the first segment"]
  Restart --> Fetch
  Fetch --> Ready{"Are all video segments available?"}
  Ready -->|"Yes"| Package["Package video and audio"]
  Ready -->|"No, stopped, or failed"| Keep["Try to close the current part and save progress"]
  Package --> Save{"Did Chrome save the output file?"}
  Save -->|"Yes"| Cleanup["Remove temporary files"]
  Save -->|"No"| Report["Show that the file was not saved"]
```

_Figure: The download flow checks saved progress, reuses a valid prefix, fetches remaining segments, then packages and saves the completed video._

FFmpeg is the bundled media program that packages the downloaded video and audio. This step is called **remuxing**: FFmpeg copies the existing streams into the selected file format without compressing them again. MPEG-4 Part 14 (MP4) saves a selected Web Video Text Tracks (WebVTT) subtitle as a matching file beside the video, while Matroska (MKV) can store that subtitle inside the video file.

## Chrome saving a completed file

Chrome can finish saving a file after the extension first requests the save. The extension checks the current status and listens for a later status event if the file is still in progress.

```mermaid
sequenceDiagram
  actor Person as Person using Chrome
  participant Extension as Extension downloader
  participant Downloads as Chrome Downloads
  Person->>Extension: Start the video download
  Extension->>Downloads: Request a file save
  Downloads-->>Extension: Return a download identifier
  Extension->>Downloads: Check the current status
  Downloads-->>Extension: Return the current status
  alt Chrome reports completion or interruption
    Extension-->>Person: Show the save result
  else Chrome is still saving the file
    Note over Downloads: Chrome continues the save
    Downloads-->>Extension: Event: file completed or interrupted
    Extension-->>Person: Show the save result
  end
```

_Figure: Chrome returns a download identifier for status checks and later sends an event when an ongoing save completes or stops._

Chrome returns an identifier for the save request. The extension uses it to check whether that specific file is still downloading, has finished, or was interrupted. If it is still in progress, Chrome sends a later notification when its state changes.

## Resuming a download

Before reusing saved parts, the extension compares the checkpoint with the expected total segment count and the saved files' names and sizes. A checkpoint records closed files, how many segments each contains, and each file's expected size. This detects a missing file or a size mismatch, but it does not prove that every byte in a file is unchanged.

For example, suppose a video has five ordered segments and the checkpoint lists a valid part file containing the first two. Resume reuses those two segments, then fetches the last three. If the checkpoint or a listed file is missing or does not match, the extension removes the temporary parts and starts from segment one.

```mermaid
flowchart TD
  Start["Resume the video download"] --> Check["Compare checkpoint with saved part files"]
  Check --> Valid{"Do the files match the checkpoint?"}
  Valid -->|"Yes"| Reuse["Reuse the saved prefix"]
  Reuse --> Fetch["Fetch remaining segments"]
  Valid -->|"No"| Restart["Remove temporary parts and start at segment one"]
  Restart --> Fetch
```

_Figure: A valid checkpoint reuses the saved prefix before fetching missing segments, while a mismatch restarts from the first segment._

When a download stops while a part is being written, the Downloader tries to close the part and save progress. That attempt can fail, so the latest part may need to be fetched again.

A stable resume key identifies the same video even if the host issues a new signed media address. A signed address contains a temporary token that can grant access to media, so keep it private.

Before starting or retrying a video, the Downloader checks whether a signed media manifest has expired or is close to expiring. When it needs a fresh address, the extension refreshes the stream from the Topic's embedded player or source page while keeping completed Topic progress intact. See [refreshing expiring signed manifests](embedded-players-and-refresh.md#refreshing-expiring-signed-manifests) for the full sequence and module flow.

For a Track download, the extension can skip a completed file when Chrome's Downloads history still reports it as present. After deleting a file outside the extension, let Chrome refresh that history before resuming. The [maintenance guide](maintenance.md#retry-a-file-deleted-outside-chrome) explains this case.

## Progress countdown and run controls

During an active Track download, the Downloader displays an estimated countdown beside the overall progress percentage. Because videos take much longer than Markdown notes, subtitles, or images, the estimator tracks durations per resource kind instead of sharing one global download pace:

- **Per-kind duration model:** Starts from "Empirical Priors" so early fast files do not distort remaining video times, then shifts toward measured durations through "Bayesian Shrinkage" and a "Blended Mean/EWMA" average while clamping single-item spikes with "Outlier Winsorization".
- **Active-only timing and in-flight updates:** Tracks elapsed time on an "Active-Only Clock" that excludes idle pauses longer than 30 seconds, and uses "In-Flight Progress Blending" so early ticks on a slow video stay steady.
- **Display stability:** Applies "Time-Normalized Asymmetric Smoothing" (settling faster on speedups than temporary slowdowns), "Stall Capping" (stopping live countdown decay after 15 seconds without progress), and "Progressive Rounding" (exact seconds under 2 minutes, 5-second steps up to 10 minutes, whole minutes up to 1 hour, and hours plus minutes above 1 hour).

Download controls stay locked while a Track run is active, the countdown clears when the run stops, and the first failure detail appears in the Track download summary. See [Track countdown estimation](track-countdown.md) for the full pipeline diagram, constants, and worked numeric examples.

The [architecture guide](architecture.md) shows how the downloader, temporary storage, and Chrome Downloads relate. Read [subtitles and FFmpeg remuxing](subtitles-and-remuxing.md) for caption cleanup and container packaging, [companion documents and Markdown export](companion-documents.md) for non-video files, and the [testing guide](testing-and-quality.md) for checks covering packaging, subtitles, and interrupted work.
