# Project map

OPFS Media Packager is a Chrome extension whose browser pages connect page reading, user controls, media downloads, and saved files. Use this map to find the code that owns a behaviour, then follow the related tests to see how that behaviour is checked.

```text
src/
├── background.ts / background/
├── content.ts / content/
├── page-track-probe.ts / page-track-probe/
├── popup.ts / popup.html / popup/
├── track.ts / track.html / track/
├── app.ts / index.html / app/
├── scss/
│   ├── app.scss / popup.scss / track.scss
│   ├── app/
│   ├── popup/
│   └── track/
├── lib/
└── tests/
```

_Figure: Browser entry points, SCSS page styles, shared rules, and tests are grouped under the extension's `src/` directory._

| Area                                                                  | Responsibility                                                                                                   | Start here when…                                                  |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Background coordinator ([`src/background.ts`](../src/background.ts))  | Receives messages, coordinates scans, and applies request permission to selected media.                          | A scan or download request stops between extension pages.         |
| Page reader ([`src/content.ts`](../src/content.ts))                   | Detects media on the open site and reports it to the extension.                                                  | A video, quality, or subtitle is missing from the popup.          |
| Track probe ([`src/page-track-probe.ts`](../src/page-track-probe.ts)) | Observes page requests and responses to find Track Topics and their resources.                                   | The Track scan misses a Topic or companion document.              |
| Popup ([`src/popup.ts`](../src/popup.ts))                             | Shows detected video streams and their download options.                                                         | The popup shows the wrong video, quality, or subtitle.            |
| Track page ([`src/track.ts`](../src/track.ts))                        | Shows discovered Topics, resource counts, and Track download settings.                                           | A Topic row, count, selection, or setting is wrong.               |
| Page styles ([`src/scss/`](../src/scss/))                             | Groups shared theme and accessibility rules with page styles. The build combines them into CSS files in `dist/`. | A page style changes or two pages need the same rule.             |
| Downloader ([`src/app.ts`](../src/app.ts))                            | Fetches video parts, packages the selected output, saves files, and resumes interrupted work.                    | A video, subtitle, or companion document is missing or incorrect. |
| Shared rules ([`src/lib/`](../src/lib/))                              | Applies media, security, Track scan, and download decisions.                                                     | More than one page needs the same rule.                           |
| Tests ([`src/tests/`](../src/tests/))                                 | Check a rule, messages between extension parts, file agreements, browser behaviour, or code boundaries.          | You need to reproduce a behaviour or protect it from regression.  |

## Inside `src/lib/`

The `src/lib/` folder holds reusable domain logic organized into seven areas.

| Subdirectory         | Responsibility                                                                                                                                             | Related guide                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `src/lib/downloads/` | Segment concurrency, download preferences, checkpoints, FFmpeg remux helpers, and Track countdown estimation                                               | [Download and resume](download-and-resume.md), [Track countdown estimation](track-countdown.md) |
| `src/lib/materials/` | Topic HTML/TipTap-to-Markdown conversion, image and SVG deduplication, cross-Track link stripping, extra-material numbering, quizzes, and PDF slide export | [Companion documents and Markdown export](companion-documents.md)                               |
| `src/lib/media/`     | HLS manifest parsing, embedded player URL normalization, stream identity, and manifest expiry checks                                                       | [Embedded players and manifest refresh](embedded-players-and-refresh.md)                        |
| `src/lib/security/`  | Sender verification, untrusted payload validation, and URL safety guards against private or malformed addresses                                            | [Extension messaging and security boundaries](extension-messaging-and-security.md)              |
| `src/lib/shared/`    | Safe filename normalization, text helpers, DOM utilities, and icon helpers shared across pages                                                             | [Design guidelines](design-guidelines.md)                                                       |
| `src/lib/subtitles/` | Subtitle filtering, language normalization, deduplication, and UTF-8 mojibake repair                                                                       | [Subtitles and FFmpeg remuxing](subtitles-and-remuxing.md)                                      |
| `src/lib/track/`     | Route-family classification, Track queue policy, planning, and uniqueness rules                                                                            | [Track scan](track-scan.md)                                                                     |

The [architecture guide](architecture.md) shows how these areas communicate, and the [testing guide](testing-and-quality.md) explains which test scope fits each change. See the [glossary](ubiquitous-language.md) for product terms used in source, tests, and these guides.
