<h1 align="center">OPFS Media Packager</h1>

<p align="center"><strong>Local-first Chrome extension for saving authorized videos, subtitles, and companion documents</strong></p>

<p align="center"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Fharness.json&style=flat-square&labelColor=14232f&logo=lighthouse&logoColor=white" alt="harness score" /> <a href="https://github.com/JoakimTeixeira/opfs-media-packager/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/JoakimTeixeira/opfs-media-packager/ci.yml?branch=main&event=push&style=flat-square&label=build&labelColor=14232f" alt="build" /></a> <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Ftests.json&style=flat-square&labelColor=14232f&logo=node.js&logoColor=white" alt="tests" /> <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Fcoverage.json&style=flat-square&labelColor=14232f&logo=v8&logoColor=white" alt="test coverage" /> <a href="docs/sonarqube.md"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Fsonar-quality-gate.json&style=flat-square&labelColor=14232f&cacheSeconds=300&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iI2ZmZiIgZD0iTTE1LjY4NS4zODZsLS40NjUuNzY2YzMuNDc3IDIuMTEyIDYuMzA1IDUuMjcgNy45NjYgOC44OUwyNCA5LjY3QzIyLjI2NiA1Ljg4NyAxOS4zMTMgMi41OSAxNS42ODUuMzg2ek04LjQ2Mi45MWwtLjMwNSAxLjA3NWM2Ljg5IDEuOTc2IDEyLjM4NCA3LjY0IDEzLjk5NyAxNC40MjFsMS4wODUtLjI1OEMyMS41MzUgOC45NzcgMTUuNzM1IDIuOTk3IDguNDYyLjkwOXpNMCAyLjY2N3YxLjM0MmMxMC45NjMgMCAxOS44ODMgOC43OTUgMTkuODgzIDE5LjYwNWgxLjM0MmMwLTExLjU1LTkuNTIyLTIwLjk0Ny0yMS4yMjUtMjAuOTQ3eiIvPjwvc3ZnPg%3D%3D" alt="SonarQube quality gate" /></a></p>

<p align="center"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Fnode.json&style=flat-square&labelColor=14232f&logo=node.js&logoColor=white" alt="node version" /> <img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FJoakimTeixeira%2Fopfs-media-packager%2Fci-badges%2Ftypescript.json&style=flat-square&labelColor=14232f&logo=typescript&logoColor=white" alt="typescript percentage" /> <img src="https://img.shields.io/badge/chrome-MV3%20120%2B-3178c6?style=flat-square&labelColor=14232f&logo=googlechrome&logoColor=white" alt="chrome mv3" /> <img src="https://img.shields.io/badge/license-GPLv3-3178c6?style=flat-square&labelColor=14232f&logo=gnu&logoColor=white" alt="license: GPL v3" /></p>

OPFS Media Packager is an academic project for personal study and authorized content. It detects Hypertext Transfer Protocol (HTTP) Live Streaming (HLS) videos, which use a `.m3u8` manifest to list small, ordered parts called segments. It can also find direct video files, Web Video Text Tracks (WebVTT) subtitles, and companion documents.

The extension stores temporary video parts in Chrome's Origin Private File System (OPFS), which is browser-managed storage. When the parts are ready, the bundled FFmpeg media tool packages the video and audio, and Chrome Downloads saves the finished file.

## Scope and limits

For content that requires sign-in, keep the source page open and signed in. Chrome uses that browser session for media requests, while the extension avoids exposing sign-in credentials. A media address can also contain a temporary token that grants access to the content, so keep it private.

OPFS Media Packager supports finished, unencrypted videos. It cannot process video protected by digital rights management (DRM), a system that controls copying, or media that requires decryption, is live, or contains audio only.

## Install for development

Install Node.js and Google Chrome first. Node.js runs the build and test tools, while npm, its package manager, installs project dependencies and runs project commands. Get Node.js from [nodejs.org](https://nodejs.org/en/download), then check both tools with `node --version` and `npm --version`.

1. Run `npm ci` to install the exact package versions recorded in the lock file.
2. Run `npm run setup:hooks` to set up checks that run before a commit.
3. Run `npm run build` to create the installable extension files in the generated `dist/` folder.
4. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose this project folder.
5. Reload an open video or Track tab so Chrome attaches the page reader. To save files without a prompt, turn off Chrome's **Ask where to save each file before downloading** setting in `chrome://settings/downloads`.

## Use

| Task                    | Steps                                                                                                                                                                                                        | Result                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Download one video      | Play the video briefly, then open the extension popup and choose a quality, subtitle, and output format before selecting **Download**.                                                                       | MPEG-4 Part 14 (MP4) saves the selected subtitle as a matching `.vtt` file, while Matroska (MKV) stores it inside the video. |
| Download a Track        | Open a Track page on the source site, open the extension popup, and select **Scan**. Review the Topics in the Track page that opens, select the Topics to download, and select **Download selected topics**. | The extension creates folders from the Sections and saves each selected Topic in order.                                      |
| Stop and continue later | Select **Cancel** on the Downloader page, change settings if needed, and select **Resume track** when ready.                                                                                                 | The queue resumes at the first unfinished Topic and reuses video parts that pass validation.                                 |

The [glossary](docs/ubiquitous-language.md) explains how the extension uses Track, Section, Topic, video stream, segment, and companion document. For a test or code change, see [testing and quality](docs/testing-and-quality.md) for what each check verifies.

## Development commands

| Command                 | Purpose                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `npm run build`         | Build the extension and confirm every required browser file exists.                                         |
| `npm test`              | Run the automated unit, integration, contract, and architecture tests.                                      |
| `npm run test:e2e`      | Run browser flows in Chromium, the open-source browser behind Chrome, with Playwright, a browser test tool. |
| `npm run test:mutation` | Temporarily change selected rules and check whether tests detect the changes.                               |
| `npm run format:check`  | Check source and documentation formatting with Prettier.                                                    |
| `npm run lint`          | Check extension scripts and page code with automated style rules.                                           |
| `npm run check:quality` | Check repeated code, unused code, and product vocabulary.                                                   |
| `npm run verify`        | Build the extension and run its formatting, code, type, and test checks.                                    |

## Documentation

Start with the [documentation index](docs/README.md) to find a guide by task. The [application changelog](docs/CHANGELOG.md) contains release history.

## License

Licensed under the [GNU General Public License v3.0](LICENSE). Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) to learn how to contribute.
