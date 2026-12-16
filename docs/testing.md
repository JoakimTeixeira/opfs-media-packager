# Test coverage and test pyramid

Run `npm run verify` for the local continuous integration checks. The pre-commit
hook and GitHub workflow also verify the test pyramid using the results from
Vitest and Playwright.

## Code coverage

The test coverage badge reports the overall SonarQube percentage of covered lines and conditions. The local coverage check also requires at least 80% combined line and branch coverage. The separate line coverage check measures executable TypeScript lines
under `src/` covered by Vitest. Test files and TypeScript declarations are
excluded. The coverage check requires at least 80% of these lines. Shared
rules under `src/lib/` also require 100% line coverage, 96% branch coverage
and 97% function coverage. Playwright runs browser workflows separately and
its execution does not contribute to the Vitest line percentage.

## Test pyramid

The pyramid check counts passing test cases from the Vitest and Playwright
reports. The thresholds describe the distribution of test cases, not code
coverage percentages.

| Test type    | Threshold                 | Responsibility                                           |
| ------------ | ------------------------- | -------------------------------------------------------- |
| Unit         | At least 65%              | Check individual rules and module behavior.              |
| Integration  | At least 8%               | Check collaborating modules and download workflows.      |
| Contract     | At least 4%               | Check agreements between extension components and tools. |
| Architecture | At least one passing test | Check dependency boundaries and project structure.       |
| Browser      | 2% to 15%                 | Check complete Chrome extension and page workflows.      |

The check rejects failed, skipped and flaky results. Counts provide a guard
against missing suites and an inverted pyramid. Reviewers should still
check that new behavior has tests in the appropriate layer. Run
`npm run check:test-pyramid` after generating both reports with `npm run verify`.

## Product areas

The coverage check also enforces a minimum line coverage for each source area.
The thresholds protect individual areas against regressions while the product
as a whole must reach 80%. Shared domain rules have stricter branch and function
requirements as described above.

| Source area            | Minimum line coverage |
| ---------------------- | --------------------- |
| Extension entry points | 80%                   |
| Download application   | 70%                   |
| Background services    | 70%                   |
| Content scripts        | 65%                   |
| Shared domain rules    | 100%                  |
| Page track probe       | 65%                   |
| Popup                  | 75%                   |
| Track interface        | 95%                   |

The check fails if a source area has no reported executable lines. New source
areas require an explicit threshold in `scripts/product-area-coverage.ts`.
