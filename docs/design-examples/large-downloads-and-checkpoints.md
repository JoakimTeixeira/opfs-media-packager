# Resume from a valid checkpoint

A checkpoint lists the temporary part files that contain the completed beginning of a video, along with each file's size and segment count. When the downloader resumes, it checks that the listed files match those details before reusing them.

For example, suppose a video has five ordered segments and the checkpoint lists a valid part file containing the first two. The downloader reuses those two segments, then fetches the last three.

```mermaid
flowchart TD
  Start["Resume the video download"] --> Check["Compare checkpoint with saved part files"]
  Check --> Valid{"Do the files match the checkpoint?"}
  Valid -->|"Yes"| Reuse["Reuse the saved prefix"]
  Reuse --> Fetch["Fetch remaining segments"]
  Valid -->|"No"| Restart["Remove temporary parts and start at segment one"]
  Restart --> Fetch
  Fetch --> Package["Package the complete video"]
```

_Figure: Resume either reuses the saved prefix or starts from the first segment, then fetches the remaining video data before packaging._

The check compares the total segment count, the listed files, and their sizes. It detects a missing file or a size mismatch, but it does not prove that every byte in a file is unchanged. If a download stops while a part file is being written, the downloader tries to close that file and record it in the checkpoint. If that save fails, the downloader fetches the unrecorded segments again.

The part files and checkpoint live in the Origin Private File System (OPFS), browser-managed storage. If OPFS is unavailable, temporary browser memory can hold the data, but it cannot provide the same disk-based resume.

See [Download and resume](../download-and-resume.md) to follow the full path from segment requests through file saving.
