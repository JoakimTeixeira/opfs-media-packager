# Ubiquitous Language

OPFS Media Packager uses one shared vocabulary across source code, UI copy, tests, and documentation. Link to this glossary instead of repeating its definitions.

## Core domain hierarchy

`Track → Section → Topic`

- A **Track** is an ordered collection of learning or event pages discovered on a supported site.
- A **Section** is a logical chapter, module, or grouping inside a track.
- A **Topic** is one entry inside a track (which may have a video stream, subtitles, companion documents, or any combination).

## Canonical glossary

| Term                | Meaning                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Track               | Ordered collection of sections and topics (`TrackOutline`, `TrackScan`, `TrackDownloadPlan`).                          |
| Section             | Logical grouping of topics inside a track, reflected in output folder paths.                                           |
| Topic               | One entry within a track or section (`UsableTrackTopic`, `DiscoveredTopic`, `TrackTopicDownload`).                     |
| Video stream        | Detected playable HLS or direct video source exposed in the popup or discovered for a topic.                           |
| HLS manifest        | General `.m3u8` index describing a stream (`parseHlsManifest`, `hlsManifestKind`).                                     |
| Master manifest     | Multivariant `.m3u8` manifest listing quality variants and audio or subtitle renditions (`MasterManifestAnalysis`).    |
| Media manifest      | Segment-level `.m3u8` manifest listing ordered media segments (`MediaManifestAnalysis`).                               |
| Companion documents | Supplemental non-video topic assets: Markdown notes, images, PDFs, attachments, diagrams, and slides.                  |
| Track scan          | Headless or worker-assisted scan that resolves videos, subtitles, and companion documents across a track's topics.     |
| Track queue         | Ordered batch download of selected topics with `topic`, `unauthorized`, `rate-limited`, and `engine` failure handling. |
| Segment             | One sequential chunk referenced by a media manifest.                                                                   |
| Checkpoint          | Verified OPFS resume metadata recording completed segment counts and part files.                                       |
| Remux               | Lossless repackaging of downloaded video and audio segments into MP4 or MKV via FFmpeg.                                |

## Disallowed legacy domain terms

Do not introduce or retain these legacy domain terms in extension UI, internal identifiers, comments, prose, or tests:

| Legacy term              | Replace with                                                           |
| ------------------------ | ---------------------------------------------------------------------- |
| `lesson`                 | `topic`                                                                |
| `course`                 | `track`                                                                |
| `playlist` (domain/UI)   | `track` (for topic collections) or `HLS` / `master` / `media manifest` |
| `playlist item` / `item` | `topic` (when referring to a track entry or queue failure kind)        |

## External boundary exceptions

Third-party URL routes, JSON payloads, localized site DOM strings, media filenames, and browser APIs are external protocols and must stay intact at their anti-corruption boundaries:

- **External URL routes**: `/courses/`, `/c/<slug>/sections/<id>/lessons/<id>`, and `/internal_api/courses/.../lessons/...`.
- **External API keys**: `lesson`, `lessons`, `course_sections`, `course_lessons`, `course_section_id`, `course_url`, `next_lesson_url`, `previous_lesson_url`, `prev_lesson_url`, `next_lesson`, `previous_lesson`, `prev_lesson`, `lesson_type`, `lessonType`, and API `items`.
- **Localized site DOM tokens**: page-matching patterns such as `/(?:aula|lesson|...)/i` in page readers.
- **Remote media filenames**: literal `.m3u8` filenames such as `playlist.m3u8` and `master.m3u8` in network URLs.
- **Browser and library APIs**: Chrome `manifest.json` (`getManifest()`), `chrome.downloads.DownloadItem`, HTML `listItem`, and FFmpeg concat manifests (`buildConcatManifest`).
- **Historical changelog**: `docs/CHANGELOG.md` preserves past release entries verbatim.

## Enforcement

Run `npm run check:language` (`scripts/check-ubiquitous-language.ts`, included in `npm run check:quality` and `npm run verify`) to verify documentation, HTML copy, identifiers, and UI strings stay aligned with this glossary.

Related docs: [Agent guide](../AGENTS.md), [Architecture](architecture.md), and [Project map](project-map.md).
