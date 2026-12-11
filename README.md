<h1 align="center">OPFS Media Packager</h1>

<p align="center"><strong>Local-first Chrome MV3 extension for packaging authorized videos, subtitles, and companion documents</strong></p>

<p align="center"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Fharness.json&style=flat-square&labelColor=14232f&logo=lighthouse&logoColor=white" alt="Harness Score" /> <a href="https://github.com/JoakimTeixeira/opfs-media-packager/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/JoakimTeixeira/opfs-media-packager/ci.yml?branch=main&style=flat-square&label=Build&labelColor=14232f" alt="Build" /></a> <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Ftests.json&style=flat-square&labelColor=14232f&logo=node.js&logoColor=white" alt="Tests" /> <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Fline-coverage.json&style=flat-square&labelColor=14232f&logo=v8&logoColor=white" alt="Line coverage" /> <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Fbranch-coverage.json&style=flat-square&labelColor=14232f&logo=v8&logoColor=white" alt="Branch coverage" /></p>

<p align="center"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Fnode.json&style=flat-square&labelColor=14232f&logo=node.js&logoColor=white" alt="Node version" /> <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Ftypescript.json&style=flat-square&labelColor=14232f&logo=typescript&logoColor=white" alt="TypeScript percentage" /> <img src="https://img.shields.io/badge/Chrome-MV3%20120%2B-3178c6?style=flat-square&labelColor=14232f&logo=googlechrome&logoColor=white" alt="Chrome MV3" /> <img src="https://img.shields.io/badge/license-GPLv3-3178c6?style=flat-square&labelColor=14232f&logo=gnu&logoColor=white" alt="License: GPL v3" /></p>

OPFS Media Packager is an academic project built for learning and educational purposes. It detects HLS video streams (where a `.m3u8` manifest lists sequential video pieces called segments), direct video files, WebVTT subtitles, and companion documents, buffers large streams on Chrome's Origin Private File System (OPFS) with resumable checkpoints, remuxes losslessly into MP4 or MKV via bundled FFmpeg WebAssembly, and saves through Chrome Downloads.

## Scope and limits

This repository is an academic project for learning purposes only, intended strictly for personal study and authorized content. The extension uses the page that is already open and signed in. Chrome manages the session cookies. Media URLs can contain temporary access tokens and are handled by the extension to request media, so keep them private. It supports finished, unencrypted videos. DRM-protected, encrypted, live, audio-only, and fragmented MP4 streams are outside its supported scope.

## Install for development

Prerequisites: Node.js 26.13.0 with npm and Google Chrome 120 or newer. Node.js 26.13.0 was available in the development environment for this release. Other Node.js versions have not been verified for this release. Install Node.js from [nodejs.org](https://nodejs.org/en/download), then check `node --version` and `npm --version`.

1. Run `npm ci` to install the locked project dependencies.
2. Run `npm run setup:hooks` to enable the repository's pre-commit checks.
3. Run `npm run build` to create the files in `dist/`.
4. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose this project folder.
5. Reload an open video or track tab so Chrome attaches the page detector. For unattended saves, turn off Chrome's **Ask where to save each file before downloading** setting in `chrome://settings/downloads`.

## Use

| Task                    | Steps                                                                                                                 | Result                                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Download one video      | Play the video briefly. Open the extension popup. Choose a quality, subtitle, and output format. Select **Download**. | MP4 is the default. MP4 saves a matching `.vtt` subtitle file when one is selected. MKV places the selected subtitle inside the video file. |
| Download a track        | Open a track page. Select **Scan**. Review the topics on the Track page. Select the content and choose **Download**.  | The extension creates folders from the track sections and saves each selected topic in order.                                               |
| Stop and continue later | Select **Cancel** on the Downloader page. Change settings if needed. Select **Resume track**.                         | Completed topics remain completed. The queue continues at the next unfinished topic. Completed video pieces can be reused.                  |

## Key terms

| Term         | Meaning                                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| HLS manifest | A `.m3u8` file listing a video's quality options or sequential segments.                                                                        |
| Video stream | One video shown in the popup. A stream can include several quality options.                                                                     |
| Segment      | One small sequential part of an HLS video.                                                                                                      |
| OPFS         | Chrome's private disk area for the extension. It holds temporary video pieces while a download runs.                                            |
| Remux        | FFmpeg copies the downloaded audio and video into MP4 or MKV without changing picture or sound quality.                                         |
| Track scan   | A background check that finds track topics, videos, subtitles, and companion documents. A minimized worker window is used when a page needs it. |
| Track queue  | The ordered list of track topics waiting to download.                                                                                           |

## Track queue behaviour

Every topic finishes with one result: **completed**, **cancelled**, or **failed**. A cancelled topic remains unfinished and keeps the saved resume point. A failed topic is classified so the queue can respond appropriately.

| Failure category | Meaning                                                                                                       | Queue behaviour                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Topic            | One topic has a broken or unsupported media asset.                                                            | Record the topic failure and continue with the next topic.                                                                     |
| Unauthorized     | The host returned HTTP 401 or 403, meaning the signed-in session could not access the media.                  | Stop after two consecutive access failures and preserve progress. Refresh the source page after signing in again, then resume. |
| Rate-limited     | The host returned HTTP 429 or 503, meaning it asked the extension to slow down or is temporarily unavailable. | Pause the queue immediately and preserve progress. Wait a few minutes, then resume.                                            |
| Engine           | The local download or FFmpeg engine could not finish.                                                         | Pause the queue and show the action needed before a resume.                                                                    |

The download coordinator records topic outcomes. The track scanner discovers topics and slows or stops when the host asks for fewer requests. These workflows have different retry policies. The [architecture map](docs/project-map.md) identifies their entry points.

## Architecture and engineering approach

The extension separates many reusable rules from browser workflows. Some `src/lib/` modules also interact with browser elements or network requests. [Architecture](docs/architecture.md) identifies those boundaries and their current limitations, and connects page-reader selection, message validation, and resume persistence to their owning areas and verification.

## Development commands

| Command                  | Purpose                                                                        |
| ------------------------ | ------------------------------------------------------------------------------ |
| `npm run build`          | Build the extension and confirm every required browser file exists.            |
| `npm test`               | Run unit and integration tests.                                                |
| `npm run coverage:check` | Enforce coverage thresholds for reusable logic.                                |
| `npm run test:e2e`       | Run extension flows in Chromium through Playwright.                            |
| `npm run test:mutation`  | Insert small intentional code changes and require tests to detect each change. |
| `npm run format:check`   | Verify Prettier formatting.                                                    |
| `npm run lint`           | Run ESLint and HTMLHint with zero warnings allowed.                            |
| `npm run check:quality`  | Check duplicated and unused code.                                              |
| `npm run harness:score`  | Measure repository harness maturity using `harness-score`.                     |
| `npm run verify`         | Run the release verification pipeline.                                         |

## Harness score

The Harness Score badge tracks repository engineering readiness via [harness-score](https://github.com/paladini/harness-score) across six dimensions: Context & Guides, Skills & Commands, Hooks & Guardrails, Sensors & Feedback, CI Feedback, and Hygiene & Safety. Live results are updated automatically by CI and can be measured locally with `npm run harness:score`.

## Documentation

| Topic                                                       | File                                                       |
| ----------------------------------------------------------- | ---------------------------------------------------------- |
| Architecture, patterns, boundaries, scanning, and downloads | [docs/architecture.md](docs/architecture.md)               |
| Ubiquitous language glossary and boundaries                 | [docs/ubiquitous-language.md](docs/ubiquitous-language.md) |
| Download, save, and resume behaviour                        | [docs/download-and-resume.md](docs/download-and-resume.md) |
| Why key implementation choices were made                    | [docs/decisions.md](docs/decisions.md)                     |
| Test layers and required checks                             | [docs/testing-and-quality.md](docs/testing-and-quality.md) |
| Release summaries                                           | [docs/CHANGELOG.md](docs/CHANGELOG.md)                     |
| Security controls                                           | [SECURITY.md](SECURITY.md)                                 |
| Contributing guidelines                                     | [CONTRIBUTING.md](CONTRIBUTING.md)                         |
| Maintenance workflows and troubleshooting                   | [docs/maintenance.md](docs/maintenance.md)                 |
| Staged plan for preventing download regressions             | [docs/regression-plan.md](docs/regression-plan.md)         |

## License

Licensed under the [GNU General Public License v3.0](LICENSE). Contributions are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).
