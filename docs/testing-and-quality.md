# Testing and quality

Tests protect behaviours people can observe. A unit test checks one rule, an integration test checks connected parts exchanging information, and an end-to-end test follows a person's action through the extension from the page to the visible result. The [glossary](ubiquitous-language.md) explains the Track, Section, Topic, and media terms used in these examples.

## Choose the test scope

![A test pyramid with many unit tests at the broad base, several integration tests in the middle, and a few end-to-end tests at the narrow top.](images/test-pyramid.svg)

_Figure: Tier width represents relative test quantity, with many unit tests below fewer integration checks and a small set of end-to-end flows. Feedback is typically faster near the base. Contract and architecture tests sit beside the pyramid, while mutation testing assesses how well tests detect code changes._

This distribution is called the **test pyramid**. The wide base represents many quick checks of individual rules, while the narrow top represents fewer tests that run a complete user flow in a browser. Contract tests check that files agree on names and formats. Architecture tests check which parts are allowed to depend on each other. Mutation testing is a separate technique that checks whether tests notice a deliberate change to a rule.

| Check type   | What the check runs                                                                                                            | Example in the extension                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Unit         | One rule with controlled inputs.                                                                                               | Count Portable Document Format (PDF) files in a Topic's document lists.              |
| Integration  | Connected extension code with browser or network calls under test control.                                                     | Send a Track scan message and check the returned Topic resources.                    |
| Contract     | Two files or systems that must agree on names or formats.                                                                      | Check that every extension page named by the manifest exists in the generated build. |
| Architecture | Code that must obey a dependency boundary.                                                                                     | Check that shared rules do not import a browser page.                                |
| End-to-end   | The built extension running in Chromium, the open-source browser behind Chrome, controlled by Playwright, a browser test tool. | Navigate between Tracks and check that the visible Topic list matches the open page. |
| Mutation     | A temporary, deliberate change to a rule plus the tests that cover it.                                                         | Change a decision and check that a test fails or times out.                          |

Browser tests use sample media and local pages that imitate supported sites. They cannot establish compatibility with every real video player, so inspect a sample output's format, duration, subtitles, and audio/video alignment when changing video packaging.

## Keep tests in a clear group

The project groups all test sources under `src/tests/`. Unit tests are grouped by the page or shared rule they check, while the other directories group tests by what they verify.

```text
src/tests/
├── unit/
│   ├── extension/     Popup and Track page rules
│   └── lib/           Shared media, security, and download rules
├── integration/       Messages, network replies, and connected rules
├── contract/          Agreements between files and browser permissions
├── architecture/      Allowed and forbidden code dependencies
├── browser/
│   ├── integration/   Page behaviour with test messages
│   ├── extension/     The built extension in Chromium
│   └── support/       Shared browser setup
└── support/           Reusable test inputs
```

_Figure: Test sources are grouped under `src/tests/` by scope, while reusable test setup stays in support folders._

The production extension must not import helpers from `support/`, where tests keep reusable setup and sample inputs. Each test should receive fresh browser, queue, and storage state so one test cannot change another test's result.

## Set up repeatable examples

A **dependency** is a browser service, clock, server, or file store that the extension calls. Because those outside services can return different results, a **test double** supplies a controlled response in their place. For example, a test double can return the same Track scan reply each time, so the test can check the extension's decision consistently.

A **fixture** is prepared input shared by tests, such as a fictional Topic with companion documents. A **characterization test** records what the code does before a change. Review that result first to confirm it represents behaviour the project intends to keep.

## Follow a document count from page to test

After scanning, the Track page counts each Topic's Portable Document Format (PDF) files from the returned companion-document details. The diagram shows where unit, integration, and browser tests can check that count as it moves from the page response to the visible row.

```mermaid
flowchart TD
  Source["Topic page provides companion files"] --> Reply["Track scan returns the Topic's document details"]
  Reply --> Count["Track page counts the PDF files"]
  Count --> Row["Track row displays the PDF total"]
  Unit["Unit test checks the counting rule"] -. "checks" .-> Count
  Integration["Integration test checks document details in the reply"] -. "checks" .-> Reply
  Browser["Browser test checks the visible Track row"] -. "checks" .-> Row
```

_Figure: The same PDF total can be checked at three boundaries, from the counting rule to the scan reply to the visible Track row._

For example, the sample Topic has one PDF in `documents.pdfs` and another in `documents.files`. Both fields are lists of downloadable documents, so the test should expect a count of two. The code below is an adapted excerpt from [`track-view.test.ts`](../src/tests/unit/extension/track-view.test.ts). Its import path assumes that the excerpt is placed under `src/tests/unit/extension/`.

TypeScript checks data types before the extension is built, while Vitest runs the project's tests. The `expect(...).toBe(...)` expression is an **assertion**, a check that fails when the actual count differs from the expected value:

```typescript
import { expect, test } from "vitest";
import {
  topicResourceCounts,
  type DiscoveredTopic,
} from "../../../track-view.ts";

test("should count PDFs from both document lists", () => {
  const topic: DiscoveredTopic = {
    topicIndex: 0,
    title: "Sample topic",
    folderPath: [],
    qualityOptions: [],
    documents: {
      markdown: "",
      images: [],
      pdfs: [
        {
          kind: "pdf",
          url: "https://files.example/guide.pdf",
          filename: "guide.pdf",
        },
      ],
      files: [
        {
          kind: "pdf",
          url: "https://files.example/appendix.pdf",
          filename: "appendix.pdf",
        },
      ],
      diagrams: [],
      slides: [],
    },
  };

  const pdfCount = topicResourceCounts(topic).find(
    (resource) => resource.kind === "pdf",
  )?.count;

  expect(pdfCount).toBe(2);
});
```

The expected value comes directly from the two input files, so the assertion fails if the counting rule stops including either list. A related integration test could check that the scan message carries both documents. A browser test could check that the matching Topic row displays the total of two.

## Write a failing test before the fix

Test-driven development uses a **red-green-refactor** cycle: add a test for the missing behaviour and confirm that it fails for the expected reason, change the code until the test passes, then improve the code while keeping the test passing. A setup error or a command that discovers no tests does not show whether the behaviour works.

Keep the expected result independent from the function being tested: when the input contains two PDF files, list those files and expect a total of two rather than calling the same counting helper to calculate the expected value.

Share setup only when it helps several tests express the same behaviour, and keep each test's important input near its assertion. Give tests fresh state whenever they change browser, queue, or storage values so one result cannot affect another.

## Cover failures as well as successful downloads

Track queue tests should cover a successful Topic, cancellation, one broken Topic while later Topics continue, a host limit that pauses the queue, and resuming saved progress. For media safety, give the selected Topic a valid document and a stale response from the previously selected Topic with the same filename. The download must include only the selected Topic's document.

For example, a Track scan can receive Hypertext Transfer Protocol (HTTP) status code 429, which means the host received too many requests. The scanner waits for the `Retry-After` time, then retries once. If the host returns another 429, it stops scanning and keeps the Topics found so far. A **retry** is another attempt after a temporary problem, a **timeout** means the response did not arrive within the allowed wait, and a **rate limit** asks the extension to slow down. See the [Track scan guide](track-scan.md) for how the scanner handles those responses.

### Check whether tests notice changed code

Mutation testing changes a rule temporarily to see whether a test detects the change. Stryker is the tool used here, and each changed version is a **mutant**. A failing test or timeout detects a mutant. One that cannot run because of a build or runtime error does not count toward the **mutation score**, the proportion of runnable mutants detected by tests. Review surviving mutants to find behaviours the tests do not check.

For example, a queue test expects a cancelled Topic to remain unfinished. If a mutant changes the cancellation action to mark the Topic complete, the test should fail. If it passes, the test did not catch that change.

## Run project checks

Node.js runs the build and test tools outside the browser. npm is Node.js's package manager, which installs reusable code called **packages**. The `package-lock.json` file records the exact package versions, and `npm ci` installs those same versions for each checkout.

```sh
npm ci
npm run verify
npm run test:mutation
```

`npm run verify` builds the extension, checks formatting and lint rules, checks TypeScript types, runs unit, integration, contract, and architecture tests, measures coverage, and runs browser tests in Chromium. A **linter** is an automated tool that checks code style and common errors. TypeScript checks that code uses the declared fields and value types.

Test coverage reports which production code the tests execute. It can point to rules that lack tests, although it cannot show whether an assertion checks the right behaviour. Run mutation testing separately when a change affects security, media validation, downloads, or queue decisions.

For a release review, check [security requirements](../SECURITY.md), video order, resume behaviour, Track request limits, and the links between the extension manifest and generated browser files. The [regression guide](regression-checks.md) provides user-facing examples for these checks.

## Further reading

- Michael Feathers's [_Working Effectively with Legacy Code_](https://www.pearson.com/en-us/subject-catalog/p/working-effectively-with-legacy-code/P200000008984) and Waldemar Neto's [_Construindo APIs testáveis com Node.js_](https://leanpub.com/construindo-apis-testaveis-com-nodejs) explain how to test existing code and control browser, server, and storage calls.
- Mauricio Aniche's [_Effective Software Testing_](https://www.manning.com/books/effective-software-testing?from=oreilly) covers choosing test cases from behaviour and using mutation tests. Roy Osherove and Vladimir Khorikov's [_The Art of Unit Testing, Third Edition_](https://www.manning.com/books/the-art-of-unit-testing-third-edition) covers clear, repeatable test setup.
- [The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html) explains why tests at different scopes have different speed and feedback.
- [Test Driven Development](https://martinfowler.com/bliki/TestDrivenDevelopment.html) describes the red-green-refactor cycle.
- [Playwright best practices](https://playwright.dev/docs/best-practices) explain browser tests that check user-visible behaviour.
- [Stryker mutant states and metrics](https://stryker-mutator.io/docs/mutation-testing-elements/mutant-states-and-metrics/) explain how mutation results are classified.
- Google's [Tests Too DRY? Make Them DAMP!](https://testing.googleblog.com/2019/12/testing-on-the-toilet-tests-too-dry-make.html) explains when repeating test setup helps readability. DRY in the title means “Don't Repeat Yourself,” and DAMP means “Descriptive And Meaningful Phrases.”

The [architecture guide](architecture.md) describes extension boundaries. The [project map](project-map.md) shows where those boundaries are implemented.

## Pre-commit checks

Run `npm run setup:hooks` once per checkout to enable the Git hook. The hook runs `npm run check:precommit -- --staged` before every commit. Stage all intended changes first and leave no unstaged or untracked files so the checks inspect the files being committed.

Use the Node.js version pinned in `.github/workflows/ci.yml`, install dependencies with `npm ci`, and install Chromium with `npm run setup:e2e`. Start the local SonarQube server with `npm run sonar:server:start`, or configure `SONAR_HOST_URL` and `SONAR_TOKEN` for a reachable server. The hook blocks commits when a prerequisite is missing or a check fails.

The hook checks formatting, lint, code quality, types, the Playwright version, and harness maturity first. It then builds the extension and produces coverage and ESLint reports. At most two independent checks run at once. Coverage includes extension entry points and reusable code under `src`. Tooling scripts are reported separately and excluded from product coverage. The hook verifies the combined `src/lib` results against the shared objectives of 100% lines, 96% branches, and 97% functions, and checks the [test coverage and test pyramid](testing.md) thresholds. The generated coverage badge publishes the verified SonarQube combined line and branch percentage (requiring at least 80% overall and on new code) and shows `coverage gate failed` in red when any objective fails. GitHub CI publishes badges only after successful checks, so a failed run leaves the previous published badge visible. The GitHub CI status badge shows the run result.

Browser tests and SonarQube analysis run concurrently after the build and coverage reports are ready. The SonarQube check requires a passing quality gate, zero unresolved issues, and zero security hotspots awaiting review. Check logs are written to `reports/pre-commit/`.

The browser suite uses four Playwright workers. Pre-commit SonarQube checks can reuse a successful analysis when tracked inputs, coverage and lint reports, server analysis, quality profiles, and quality gate settings match. The hook still checks the current gate and unresolved findings. Cache verification failures trigger a full scan. Set `SONAR_FORCE_SCAN=1` to force a fresh analysis. The cache lives under the ignored `reports/` directory.

Run `npm run check:precommit` to check the current working tree without committing. GitHub CI still runs its own checks in its Linux environment. Local checks cannot guarantee identical results on every CI runner.
