# Testing and Quality

OPFS Media Packager uses several test layers because a passing unit test does not prove that Chrome pages, downloaded files, or bundled extension files work together.

New or changed test names should start with `should` and describe one observable behaviour. Some existing integration tests do not yet follow this convention. Tests use the same terms as the product: HLS manifest, video stream, subtitles, companion documents, track scan, track queue, and resume point.

## Test layers

| Layer       | Command                    | What it proves                                                                                                                  |
| ----------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | `npm run test:unit`        | Checks individual `src/lib/` and `src/` behaviours. Some tests supply mock browser objects or request functions.                |
| Integration | `npm run test:integration` | Several modules work together with a local server and mocked Chrome APIs.                                                       |
| Contract    | `npm run test:contract`    | Built files, manifest entries, HTML pages, documentation limits, security expectations, and Copilot hook behavior remain valid. |
| Browser     | `npm run test:e2e`         | A real Chromium extension flow works with Playwright.                                                                           |
| Mutation    | `npm run test:mutation`    | Tests detect intentional small code changes, such as a reversed condition.                                                      |

The test pyramid keeps most tests fast at the unit layer. Integration and browser tests cover the connections that unit tests cannot observe. Mutation testing checks whether the tests would catch common implementation mistakes.

Group unit tests by their production owner in `src/tests/unit/extension/` or `src/tests/unit/lib/`. The `src/lib/` folder holds reusable extension code, including rules shared by browser entry points. The `src/` folder holds those entry points, their pages, and their supporting modules. A large entry point such as `src/background.ts` can be exercised through its messages in integration tests.

The `src/tests/` folder holds all test sources. Its top-level folders describe the scope of each check. Vitest runs integration, contract, and architecture tests. Playwright runs the browser tests in `src/tests/browser/` and writes ignored traces and other artifacts into `reports/playwright/`. The extension build bundles production imports from `src/` and `src/lib/`.

| Test group                       | Boundary exercised                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------- |
| `src/tests/unit/`                | A production rule or a small group of related rules with controlled dependencies.                 |
| `src/tests/integration/`         | A boundary such as the background message handler, the Track scanner, or the compiled page probe. |
| `src/tests/contract/`            | Agreements such as manifest permissions, bundled script imports, or valid documentation links.    |
| `src/tests/architecture/`        | Production import boundaries and browser globals in selected reusable rules.                      |
| `src/tests/browser/integration/` | Real Chromium page behavior with a simulated extension message boundary.                          |
| `src/tests/browser/extension/`   | The packaged extension with Chrome storage, messaging, pages, and downloads.                      |

Use `npm run test:e2e -- --project=extension` for packaged extension flows or `--project=integration` for browser integration. Judge the test pyramid by the behavior and dependencies covered. The two Playwright projects use the same runner at different scopes.

Feature-specific `__fixtures__/` folders hold prepared test inputs. Feature-specific `__mocks__/` folders hold simulated dependencies, such as the track scan's mocked Chrome APIs. Shared browser lifecycle helpers live in `src/tests/browser/support/`. These helpers use explicit imports; folder names do not enable automatic mocking in this project.

Use `src/tests/support/` for inputs or infrastructure genuinely shared by different layers, such as the synthetic attachment URL factory. Keep mutable Chrome state inside the layer that runs it. The browser fixture creates an isolated extension profile and download folder for each packaged flow. The Track integration harness relies on Vitest file isolation and resets its fake Chrome state for each scenario.

Popup fixtures seed detections for an active source tab and open the extension popup in a separate tab. Loading an extension page in the source tab clears its page detections during navigation.

Each source module owns its matching unit test file. Source-page tests replace browser dependencies with test doubles, and wider integration, contract, and browser tests exercise the connections between modules. Track scans exercise `background.ts`, `content.ts`, and `page-track-probe.ts`, while browser download and track flows exercise `app.ts`, `popup.ts`, and `track.ts`.

## Test techniques and intent

| Technique                 | How it is used                                                                                                                 | Value for maintenance and audit                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Test pyramid              | Put rule variants in fast unit tests. Use integration, contract, and browser tests where each can observe a distinct boundary. | The cost of the test follows the risk it can detect.                             |
| Characterization test     | A focused test records current behaviour before a risky legacy-code change.                                                    | Maintainers can refactor with a known behavioural baseline.                      |
| Seam creation             | A dependency on a browser API, clock, request, or storage boundary is isolated behind a small function or module.              | A test can control the dependency without a real browser or network host.        |
| Contract test             | The test asserts an agreement between files or layers, such as a manifest entry that must point to a built script.             | Packaging and security regressions are caught before manual testing.             |
| Integration test          | Local servers and Chrome mocks run several real modules together.                                                              | Request, authorization, retry, and scan behaviour stays repeatable.              |
| End-to-end test           | Playwright loads the built extension in Chromium and follows user flows.                                                       | The packaged extension is checked through Chrome's real interfaces.              |
| Mutation test             | Stryker changes production expressions or conditions and runs relevant tests.                                                  | Review survivors for missing assertions, uncovered code, or equivalent behavior. |
| Risk-based test selection | Security boundaries, queue transitions, retries, downloads, and adapters receive unit plus wider-flow coverage.                | The most damaging regressions receive overlapping evidence.                      |

## Required checks

| Command                      | Purpose                                                                                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                     | Install exactly the dependency versions recorded in `package-lock.json`.                                                    |
| `npm run build`              | Bundle every extension entry file and confirm browser pages reference existing files.                                       |
| `npm run format:check`       | Verify consistent formatting with Prettier.                                                                                 |
| `npm run lint`               | Run ESLint and HTMLHint. Any warning fails the command.                                                                     |
| `npm run typecheck`          | Run strict TypeScript checks.                                                                                               |
| `npm test`                   | Run all unit, integration, contract, and architecture tests with Vitest.                                                    |
| `npm run coverage:check`     | Require 100% line coverage, at least 96% branch coverage, and at least 97% function coverage for `src/lib/`.                |
| `npm run test:e2e`           | Run the real Chromium extension workflow. Run `npm run setup:e2e` once when Playwright's browser is missing.                |
| `npm run test:mutation`      | Run Stryker against the modules listed in `stryker.config.mjs`. The configured score threshold is 100%.                     |
| `npm run check:quality`      | Reject duplicated production code and unused code.                                                                          |
| `npm run check:architecture` | Check selected browser-global access and library dependencies on browser entry points.                                      |
| `npm run verify`             | Run build, formatting, lint, quality, type checks, Vitest tests, coverage and browser tests. Run mutation tests separately. |

## Test design rules

- Keep test files at or below 400 physical lines, including blank lines and comments. ESLint enforces the limit for test and spec files.
- Group unit tests by the module they exercise and name scenario files after the behaviour they cover.
- Keep the inputs that explain a scenario next to its assertions. Share repeatable setup such as a Chrome harness, a local server, or a fixture builder that supplies incidental defaults. Keep prepared inputs that are reused or bulky in the feature's `__fixtures__/` directory and simulated dependencies in `__mocks__/`. Create fresh mutable state for each test.
- Write the expected behavior first. Run the new test against the old rule and confirm that it fails at the relevant outcome. A setup error or a test that selects zero cases gives no regression evidence. Repair the rule, rerun the same test, then refactor with the test passing. Use characterization tests to record existing behavior before a risky refactor and check whether each observed outcome is part of the intended contract.
- Assert visible behaviour and meaningful state. Avoid asserting private implementation details unless they enforce a security or browser contract.
- Write the expected result independently of the production rule. Keep exact values where the value is the contract, such as a resource count. Match the relevant fields when wording, order, or metadata can vary without changing behavior.
- Use local fake servers for network cases. They make authorization, rate-limit, retry, and timeout behaviour repeatable.
- Cover the success path, cancellation, one-topic failure, session-wide failure, and resume behaviour for a track queue.
- Add a browser test when a change crosses extension pages, Chrome APIs, or a real download flow.
- Run mutation testing after changing protected logic. Compare each survivor with the intended behavior. Add a test for a meaningful counterexample, simplify unreachable logic where appropriate, and record the reason for any equivalent mutant that has the same observable behavior. Keep the existing mutation threshold.

## Track resource example

| Layer       | What the PDF regression test proves                                                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | A PDF reported as a slide link becomes a downloadable PDF. Repeated links count once, existing attachment metadata wins, and an interactive deck stays in Slides when its query mentions a PDF. |
| Integration | A Topic document message preserves the recovered PDF. A saved Track scan hands the same file to the table and the download queue.                                                               |
| Browser     | Chromium displays a PDF count and a Slides count on a Topic that has both resources. The download browser test continues to cover its multi-video and companion document workflow.              |
| Mutation    | Stryker changes recovery and deduplication decisions to check whether the tests catch the altered outcomes.                                                                                     |

Use the browser to inspect visual distinctions such as icon silhouettes. Comparing the serialized drawing paths can pass for two icons that are hard to tell apart. A visual snapshot is useful when the team can maintain a stable rendering environment and review intentional changes.

PDF recovery uses the URL path and existing attachment references. A link with an opaque destination and no recorded PDF metadata may still require the page adapter to supply its format.

## Reviewing the existing suite

Review the runner inventory before and after a folder move. A green run proves only the collected cases. Compare the production files included in coverage and mutation reports, then check the build's source maps for test dependencies.

Use a representative fault to validate each repaired assertion. Try a manifest whose qualities arrive out of order, a quality option that renders disabled, a video file missing its audio track, or an extension bundle with an unresolved import. For a test that expects no message, first observe a message that proves the relevant detection ran. Use the resulting behavior as evidence before replacing a check that searches source text.

The audit replaced selected source checks with runtime tests and retained explicit manifest and request settings. The remaining source text checks in the security contract provide a static backstop. They can miss dead code and should be paired with boundary tests where possible.

Several probe fixtures still use a short delay while the page script observes a response that has no completion message. Where a message or state transition is observable, wait for that outcome before making assertions.

These practices follow the legacy-code workflow of first creating a seam, then writing a characterization test, then making the smallest safe change. They also support refactoring practices such as extracting focused methods, moving behaviour to the object that owns the data, replacing primitive flags with named types, and removing duplicate logic only after behaviour is covered.

## Code quality rules

The project uses strict TypeScript, immutable values where practical, small focused functions, and named domain types. Code should state the product concept it handles with full, unabbreviated names instead of generic names (`data`, `value`, `result`) or cryptic abbreviations (`ch`, `ext`, `ff`, `msg`, `res`); ESLint enforces this via `id-length` (`min: 3`, exceptions `id` and `_`) and `id-denylist`.

ESLint limits branching complexity. jscpd detects copied production code. knip finds unused files, exports, types, and packages. These checks protect maintainers from hidden coupling and code that has no active owner.

The lint configuration also enforces the Object Calisthenics profile used by this functional TypeScript project. It rejects `let`, `var`, `else`, nested ternaries, parameter reassignment, deep nesting, and high cognitive complexity. Named context objects replace long parameter lists as the code is refactored. [Object Calisthenics profile](object-calisthenics.md) explains the complete profile and the rules that require design review.

## Release evidence and audit review

| Review question                                                                | Evidence                                                                                                                           |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Does a browser page accept untrusted data safely?                              | Security and message tests in `src/tests/`, the contract suite, and [security controls](../SECURITY.md).                           |
| Does an HLS download preserve segment order and recover after an interruption? | Segment and checkpoint tests in `src/tests/`, local integration tests, and browser download flows.                                 |
| Does a track scan respect host request limits?                                 | Track-probe integration tests cover one request in flight, `Retry-After`, and the repeated-429 circuit breaker.                    |
| Can an implementation change evade the tests?                                  | The Stryker report shows which generated changes were killed, survived, lacked coverage, or timed out within the configured scope. |
| Can a packaging or documentation change break the extension?                   | The contract suite checks the manifest, built files, HTML, security requirements, anonymization, and documentation size.           |

For a review, start with `npm run verify`. Run `npm run test:mutation` when core rules, security boundaries, queue transitions, or retry behaviour change. Keep the command output or continuous-integration record with the release evidence.

Coverage thresholds apply to production modules in `src/lib/`. Mutation testing covers the modules explicitly listed in [stryker.config.mjs](../stryker.config.mjs). Run `npm run test:mutation -- --mutate src/lib/materials/topic-pdf-recovery.ts` for focused feedback on PDF recovery. Continuous integration runs coverage and browser checks. Run the mutation gate separately and record its scope, killed mutants, survivors, and timeouts with review evidence.

## Reading behind the guide

- Michael Feathers, _Working Effectively with Legacy Code_, chapters 4, 8, 11, 13, and 18. Find a seam where a rule can be exercised, characterize behavior around the affected area, and keep diagnostic tests readable.
- Waldemar Neto, _Construindo APIs testáveis com Node.js_, chapters on test driven development, integration, and directory structure. Start with a meaningful boundary when its wiring is uncertain, then move variations to the smaller rule that owns them. Keep startup and reusable configuration separable so a test can run with controlled dependencies.
- Mauricio Aniche, _Effective Software Testing_, chapters 1–3 and 6–10. Derive cases from the specification first, then use coverage to inspect missed code and mutations to challenge the assertions. Keep larger tests for risks that require interacting components.
- Roy Osherove and Vladimir Khorikov, _The Art of Unit Testing_, chapters 7–10 and 12. Assert outcomes, use deterministic inputs, keep per-case setup visible, and share narrowly scoped helpers when they improve readability.
- Online references for test scope, setup, failing test evidence, browser assertions, and mutation interpretation. Ham Vocke's _The Practical Test Pyramid_, Google Testing Blog's _Tests Too DRY? Make Them DAMP!_, Martin Fowler's _Test Driven Development_, Playwright's _Best Practices_, and Stryker's _Mutant States and Metrics_.

The books support starting at different layers for different risks. Feathers and Neto start at a wider boundary when dependencies or wiring make the behavior hard to observe. Aniche then separates specification cases from structural checks, while Osherove and Khorikov explain why repeating the same case through the browser adds maintenance cost. For a Track scan, the integration test can establish that a saved Topic reaches the download queue, and unit tests can explore the file variants that make the queue input correct.

Folder location is a navigation choice. Neto's Node.js example groups tests at the repository root, and Next.js also uses a central test tree by scope. Vue keeps unit tests near the packages they protect. In this extension, `src/tests/` provides a single group with a project map back to the production owners in `src/lib/` and the extension entry points.

The current browser suite uses local test media and simulated sites. It does not establish compatibility with every real site or prove audio and video synchronization across every player. When modifying packaging, inspect a representative output file and record the media format, duration and subtitle behaviour.

The documentation link test checks local paths in all Markdown files under `docs/` and rejects cross-file section links, which may not navigate in every preview. It does not validate external websites or whether documentation claims still match the implementation. A reviewer should compare changed claims with their referenced code and tests.

Related docs: [README](../README.md), [Architecture](architecture.md), [Decisions](decisions.md), and [Security](../SECURITY.md).
