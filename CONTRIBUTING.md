# Contributing to OPFS Media Packager

Thank you for taking the time to contribute. This guide explains the contribution workflow, repository layout, engineering rules enforced by CI, and issue reporting expectations.

> **New to the codebase?** See [README.md](README.md) for prerequisites, local extension setup, and the development command reference.

## How contributions work

1. **Open an issue first** for new features, behavioral changes, or site-adapter proposals so scope and architecture align before code is written. Small bug fixes, test additions, and documentation fixes can go straight to a pull request.
2. **Fork and branch** from `main` using a descriptive branch name (for example, `fix/subtitle-language-match` or `feat/track-export-filter`).
3. **Keep pull requests focused** on a single change, write clear commit messages, and add or update tests that reproduce the behavior.
4. **Link the issue and report verification** in the pull request description, listing the commands you ran and their outcomes.

### AI-assisted contributions

Using coding agents is welcome. This repository maintains an L4 agent harness (automated guides, skills, hooks, and checks that help coding agents stay safe and accurate) alongside strict local hooks. Two expectations apply:

- **Own every line:** You must understand, review, and be able to explain every change you submit. Unreviewed agent output is rejected.
- **Disclose and verify:** Note in the issue or pull request when an agent was used, and run the automated checks locally before requesting review.

## Project layout

| Path         | Responsibility                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `src/`       | Chrome Manifest V3 (MV3) entry points (`background.ts`, `content.ts`, popup, track page, downloader) |
| `src/lib/`   | Reusable domain logic (HLS parsing, segments, subtitles, companion documents)                        |
| `src/tests/` | Unit, integration, contract, and Playwright Chromium end-to-end test suites                          |
| `scripts/`   | Build, ubiquitous-language verification, and CI badge generation scripts                             |
| `docs/`      | Architecture guides, decisions, testing expectations, and changelog                                  |
| `vendor/`    | Bundled third-party FFmpeg WebAssembly assets (do not modify unless upgrading FFmpeg)                |

See [docs/project-map.md](docs/project-map.md) for module entry points and [docs/maintenance.md](docs/maintenance.md) when tracking down where a behavior lives. Do not commit generated output directories (`dist/`, `coverage/`, `reports/`).

## Engineering and review conventions

Automated contract tests and linters enforce several rules beyond basic compilation:

- **Ubiquitous language:** Follow the `Track`, `Section`, and `Topic` terminology (plus _companion documents_) documented in [docs/ubiquitous-language.md](docs/ubiquitous-language.md). CI checks documentation, HTML, source, and tests via `npm run check:language`.
- **Naming and control flow:** ESLint enforces `--max-warnings=0`, full unabbreviated identifiers (`id-length` minimum `3`, rejecting abbreviations such as `ch`, `ext`, `ff`, `msg`, `res`), and shallow functions. Core entry points forbid `else` branches and nested ternaries.
- **Architecture boundaries:** Keep browser APIs, network requests, and storage in `src/` while keeping pure domain logic in `src/lib/`, as defined in [docs/architecture.md](docs/architecture.md).
- **Anonymized test data:** Use synthetic hostnames only (such as `.example` or `.test`) in tests, fixtures, and documentation.
- **Documentation limits:** Keep `README.md` at `100` lines or fewer, all other Markdown files at `200` lines or fewer, and keep every relative Markdown link and `#section` anchor pointing to an existing file and heading.

## Commit messages

The `commit-msg` hook checks the message after Git opens the commit editor.
Use a capitalized title of at most 100 characters without ending punctuation.
Leave a blank line, then start with a bullet explaining the reason
for the change. Add at least one bullet describing the implementation.
Use two to six bullets in total, including the motivation. Format code
identifiers, commands, and paths with inline backticks. Include at least one
formatted reference in the description.
For example

```text
Synchronize page state before recording manifests

- prevent valid video manifests from being discarded during navigation
- capture the tab generation in `captureManifestPageGeneration` after synchronizing page state
- cover stale page rejection
```

Run `npm run setup:hooks` after cloning to enable the repository hooks.

## What CI checks on your PR

Local pre-commit hooks (`npm run setup:hooks`) run lint, strict TypeScript type-checking, and unit tests before each commit. Pull requests run the full pipeline documented in [docs/testing-and-quality.md](docs/testing-and-quality.md):

- **Full verification (`npm run verify`):** Builds `dist/`, checks Prettier Unix line-ending (LF) formatting, runs ESLint and HTMLHint, validates TypeScript, runs all Vitest suites, enforces `100%` line and `96%` branch coverage on `src/lib/`, and runs Playwright Chromium E2E tests (install Chromium locally with `npm run setup:e2e`).
- **Mutation testing (`npm run test:mutation`):** Run separately when changing protected domain modules in `src/lib/` to confirm tests catch injected faults.
- **Harness maturity (`npm run harness:score`):** Must remain at `L4 · 105/105 (100%)` when modifying agent guides, skills, hooks, or CI checks.

## Reporting issues and security

- **Bug reports:** Include your Chrome version, clear reproduction steps, expected vs. actual behavior, and whether the issue occurred in the single-video popup or the Track downloader.
- **Privacy and tokens:** Never paste signed media URLs, session cookies, authorization headers, or private account data into issues or pull requests.
- **Scope:** Do not submit requests or pull requests to bypass DRM, decryption, paywalls, or access controls.
- **Security vulnerabilities:** Review [SECURITY.md](SECURITY.md) before filing public issues involving extension trust boundaries or origin checks.

## License

By contributing to OPFS Media Packager, you agree that your contributions will be distributed under the [GNU General Public License v3.0](LICENSE).
