# Project map

| Path                                           | Responsibility                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| `src/background.ts`                            | Tracks media requests, coordinates scans, and applies temporary request rules. |
| `src/content.ts` and `src/page-track-probe.ts` | Read page structure, detect players, and scan track topics.                    |
| `src/popup.ts` and `src/popup.html`            | Show detected video streams and start a single download or track scan.         |
| `src/track.ts` and `src/track.html`            | Let the user select track topics and track download settings.                  |
| `src/app.ts` and `src/index.html`              | Download segments, resume work, package media, and show progress.              |
| `src/lib/`                                     | Reusable production rules for media, downloads, Track scans, and security.     |
| `vendor/ffmpeg/`                               | Bundled FFmpeg code used to package downloaded media.                          |
| `src/tests/`                                   | Unit, integration, contract, architecture, and browser tests.                  |
| `reports/playwright/`                          | Ignored Playwright output, including traces from failed browser tests.         |

Related docs: [README](../README.md), [Ubiquitous language](ubiquitous-language.md), [Decisions](decisions.md), [Testing and quality](testing-and-quality.md), and [Security](../SECURITY.md).
