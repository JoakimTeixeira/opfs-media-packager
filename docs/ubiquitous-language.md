# Ubiquitous language

Ubiquitous language means using the same product terms in the extension, source code, tests, and documentation. Shared names help a reader connect a button, a rule, and a test to the same behaviour.

## The Track hierarchy

```text
Track
└── Section
    └── Topic
```

_Figure: A Track contains Sections, and each Section contains Topics._

A **Track** is an ordered set of learning or event content. A **Section** groups related Topics inside a Track. A **Topic** is one entry in a Section and may have a video, subtitles, companion documents, or any combination of them.

## Product terms

| Term                                                    | Meaning in this extension                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Video stream                                            | A playable video source discovered on a page or for a Topic. One source can offer several quality options.                                                                                                                                                                                                     |
| Hypertext Transfer Protocol (HTTP) Live Streaming (HLS) | A streaming method that describes ordered media segments in `.m3u8` manifests. A master manifest links quality choices to media manifests.                                                                                                                                                                     |
| Master manifest                                         | An HLS file that lists available quality choices and links to their media manifests.                                                                                                                                                                                                                           |
| Media manifest                                          | An HLS file that lists the ordered segments for one video or audio stream.                                                                                                                                                                                                                                     |
| Segment                                                 | A small, ordered piece of an HLS video or audio stream. The downloader fetches segments, then packages the complete media.                                                                                                                                                                                     |
| Temporary part file                                     | A browser-managed file that groups several consecutive video segments while the Downloader works. A checkpoint records its size and the segments it contains.                                                                                                                                                  |
| Subtitle                                                | Text that displays spoken content, usually from a Web Video Text Tracks (WebVTT, `.vtt`) file.                                                                                                                                                                                                                 |
| Companion document                                      | A non-video resource linked to or attached to a Topic. It can be a Markdown note, PDF, image, or diagram. A presentation link can be exported as a PDF, while attached `.ppt`, `.pptx`, `.docx`, and `.xlsx` files keep their original types, and `.ppt`/`.pptx` files count under **Slides** in Track review. |
| Media host                                              | The server that provides the learning page, its API responses, or media files.                                                                                                                                                                                                                                 |
| Page adapter                                            | Route classification identifies a supported page pattern, then scan handling reads and validates its Track and Topic details. A matching route alone does not confirm that the page loaded correctly.                                                                                                          |
| Track scan                                              | A search that finds Topics and the videos, subtitles, and companion documents available for each one.                                                                                                                                                                                                          |
| Track queue                                             | The ordered set of Topics selected for download. The queue records which Topics completed, were cancelled, or failed so it can decide what to retry.                                                                                                                                                           |
| Checkpoint                                              | A saved list of closed temporary part files, their sizes, and the number of segments in each. The Downloader compares it with the saved files before reusing a completed prefix.                                                                                                                               |
| Origin Private File System (OPFS)                       | Browser-managed storage the extension uses for temporary part files and checkpoints.                                                                                                                                                                                                                           |
| Remux                                                   | Copying existing video and audio into MPEG-4 Part 14 (MP4) or Matroska (MKV) without compressing them again. The bundled FFmpeg media program performs this work.                                                                                                                                              |

## Names at website boundaries

Some websites use different words for the same product concept. A page response may call a Topic a `lesson`, for example. Keep the website's field name where the extension reads that response, then use **Topic** in extension logic, tests, and user-facing text. The same rule applies when an external page uses `course` for a Track or `playlist` for a media manifest.

These external names are part of the website's protocol, the required field names and data structure used to exchange information. Renaming a field while reading a response could stop the extension from understanding the page. The adapter can translate that field into **Topic** after it reads the response, which keeps the extension's vocabulary consistent without changing the website's format.

## Terms to avoid in product code and copy

| Avoid when describing a Track         | Use     |
| ------------------------------------- | ------- |
| `course`                              | `Track` |
| `lesson`                              | `Topic` |
| `playlist` for a set of Topics        | `Track` |
| `playlist item` or `item` for a Topic | `Topic` |

Keep literal external field names, web addresses, filenames, and Chrome function names where a website or browser requires them. Do not copy those names into new internal identifiers or user-facing text.

For an example of a website route that keeps its external wording while the extension uses Topic, see [Track page structure](track-scan.md#read-different-page-structures). The [project map](project-map.md) links product areas to the code that owns them.
