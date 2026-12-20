# Subtitles and FFmpeg remuxing

Downloading a video is only half the job. We also need to keep only real spoken subtitles, fix garbled accented letters, and wrap dozens of tiny video chunks into one normal `.mp4` or `.mkv` file that any video player can open.

## Part 1: cleaning up subtitles

Most online players use **WebVTT** (Web Video Text Tracks, `.vtt`) text files to display timed text on screen. See [MDN: WebVTT API](https://developer.mozilla.org/en-US/docs/Web/API/WebVTT_API) for a short overview.

### Example 1: real spoken captions vs. preview thumbnails

Players reuse `.vtt` files for hover preview thumbnails (called **storyboards**) and chapter markers. Without filtering, those fake subtitle tracks clutter the language menu.

```text
Real spoken caption (KEPT):          Storyboard thumbnail map (FILTERED OUT):
  WEBVTT                               WEBVTT

  00:00:01.000 --> 00:00:04.000        00:00:00.000 --> 00:00:05.000
  Welcome to the overview.             thumbs.jpg#xywh=0,0,160,90
```

We reject tracks whose path names preview images (`mosaic`, `storyboard`, `thumbnail`, `sprite`, `preview`) or chapters (`chapters.vtt`), and verify that at least one timed block contains spoken text rather than `#xywh=` image coordinates.

### Example 2: removing duplicate language entries

The same subtitle track is often spotted twice: once inside the video manifest and once as a direct `.vtt` request with a different address. Matching only by address would show **Portuguese** twice, so deduplication keeps one usable track per human-readable language:

```text
Found:
  1. https://cdn.example/subs/master-pt.vtt   language: "pt-BR"
  2. https://cdn.example/subs/player-pt.vtt   language: "Portuguese"
  3. https://cdn.example/subs/master-en.vtt   language: "en"

Shown in menu:
  - Portuguese
  - English
```

### Example 3: repairing garbled accents (mojibake)

Computers store letters as numbers using a translation key called a **character encoding**. Read [W3C: Character encodings for beginners](https://www.w3.org/International/questions/qa-what-is-encoding) for a gentle 5-minute intro.

When text saved in **UTF-8** (the standard web encoding) is mistakenly read as older **Windows-1252**, accented characters scramble into gibberish called **mojibake**:

```text
Before repair (UTF-8 bytes misread as Windows-1252):  AtenÃ§Ã£o, CafÃ©
After repair  (decoded back as strict UTF-8):         Atenção, Café
```

Repair checks text line by line and applies the fix only when it reduces garbled character markers.

## Part 2: remuxing vs. re-encoding (the shipping-box analogy)

Think of a video file like a shipment:

- The **video and audio streams** are the product inside the box.
- The **container** (`.mp4` or `.mkv`) is the shipping box that holds the streams together. See [MDN: Media container formats](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers) for a short guide.

| Method                        | Analogy                                     | Speed and quality                                                             |
| ----------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------- |
| **Remuxing** (what we do)     | Moving the untouched item into a new box    | Very fast (seconds), 100% identical quality                                   |
| **Transcoding** (re-encoding) | Repainting the item to fit a different size | Slow (minutes), slight quality loss, heavy Central Processing Unit (CPU) load |

### Why we stage chunks in private browser storage

A Hypertext Transfer Protocol Live Streaming (HLS) video arrives as dozens or hundreds of small MPEG Transport Stream (`.ts`) segments. Holding an entire long video in browser memory (RAM) can crash the tab. Instead, the Downloader writes chunks into Chrome's [MDN: Origin private file system](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system) (OPFS), a private disk area managed by the browser for the extension.

Every 100 segments, the Downloader seals a temporary part file (such as `part-000001.ts`) and saves a checkpoint so an interrupted download can resume cleanly. When stream timing resets mid-video (an HLS **discontinuity**), it starts a fresh part file so playback stays in sync.

### Packaging with FFmpeg inside Chrome

Once every segment is saved, bundled [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) runs directly inside the browser using [MDN: WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly) (Wasm), a technology that lets compiled media libraries run in Chrome without installing desktop tools.

```mermaid
flowchart TD
  Segments["Downloaded HLS chunks"] --> Parts["Seal into 100-chunk OPFS part files"]
  Parts --> Discont["Start a new part when timing resets (discontinuity)"]
  Discont --> Join["Pass ordered part list to FFmpeg Wasm"]
  Join --> Remux["Remux pass: copy video and audio untouched"]
  Remux --> Fast["Faststart pass: move MP4 index to front for instant playback"]
  Fast --> Save["Hand finished file to Chrome Downloads"]
```

_Figure: HLS chunks are grouped into OPFS part files, remuxed without re-encoding by FFmpeg Wasm, indexed for instant playback, and saved through Chrome Downloads._

The **faststart pass** moves an MP4 file's table of contents (called the `moov` atom) to the beginning of the file so you can click play or jump ahead immediately without waiting for the player to read the whole file.

When packaging or downloading fails, errors fall into four plain buckets so the queue responds sensibly: **rate-limited** (HTTP `429`/`503`), **unauthorized** (HTTP `401`/`403`), **engine or storage** (FFmpeg, memory, or disk quota), and **isolated Topic error** (one broken resource that should not stop the rest).

## Part 3: saved output (MP4 vs. MKV) and scope limits

```text
If you choose MP4:                 If you choose MKV:
  1.1 Intro.mp4                      1.1 Intro.mkv  (subtitle tucked inside)
  1.1 Intro.vtt  (beside the video)
```

| Format | Best when                                                              |
| ------ | ---------------------------------------------------------------------- |
| MP4    | You want maximum compatibility across phones, TVs, and desktop players |
| MKV    | You want one self-contained file with selectable built-in captions     |

Only finished, unencrypted videos are supported. Digital Rights Management (DRM), encrypted streams, live broadcasts, audio-only streams, and fragmented MP4 streams (streams split into MP4 fragments instead of standard MPEG-TS segments) are outside scope.

**Next in onboarding:** [Track countdown estimation](track-countdown.md). See also [Download and resume](download-and-resume.md) for checkpoint reuse and [Project map](project-map.md) when you are ready to browse the code.
