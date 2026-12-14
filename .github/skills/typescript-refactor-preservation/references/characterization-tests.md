# Characterization tests

Read this reference when the code's intended behavior is unclear, existing coverage is incomplete, or a test has to move with an extracted module. It explains how to record existing behavior and use the test scope that gives useful feedback.

## Record what the code does today

A characterization test captures an outcome from the unchanged implementation. It helps protect behavior when no complete specification exists. Begin with a real caller and an observable result, then use an anonymized input that preserves the meaningful conditions.

### Example: record a surprising existing result

Suppose the unchanged application trims a profile name and displays `Guest` when the saved name contains only spaces. If that result is surprising, first run this test against the unchanged revision. Once it passes there, keep it green during the structural refactor while the team decides separately whether the fallback should change.

```ts
import { expect, it } from "vitest";

type Profile = { displayName: string | null };

function formatProfileName(profile: Profile): string {
  return profile.displayName?.trim() || "Guest";
}

it("uses the existing fallback for a whitespace-only name", () => {
  const result = formatProfileName({ displayName: "   " });

  expect(result).toBe("Guest");
});
```

If the expected value is not known, first run a temporary assertion that reveals the received value in the test output. Replace it with the observed value, then rerun the test on the unchanged revision. The characterization test used during refactoring must pass before any structural edit begins.

An observed result can be surprising or wrong. Record it as current behavior, mark the suspected bug, and confirm whether correcting it is in scope. A refactor preserves it. A bug fix changes it through a separate red-green test.

## Choose cases from the effects

Use the result trace in [Change safety and test locations](change-safety-and-test-points.md) to identify what the extraction could affect. Make a short list of user-visible results that covers:

- The main successful outcome
- Each affected conditional branch and default
- Failure paths and cleanup behavior
- Boundary values, empty values, or extreme input sizes relevant to the code
- Ordering, timing, and state invariants that callers can observe

Prefer assertions about the observable result. A test that checks an internal helper call can pass while the final result is wrong, and it can make a safe module move harder by binding the test to a private name.

Keep examples anonymous. Use the project's domain terms when they explain the behavior, and avoid real user data, URLs, credentials, or signed tokens.

## Match test scope to the behavior

| Test scope | Use when | Example for a retry rule |
| --- | --- | --- |
| Unit | A pure rule or one isolated collaborator decides the result | Check that a retry delay is clamped to the supported range |
| Integration | Multiple production parts must cooperate for the result to be correct | Check that a retry request passes through the scheduler adapter |
| End-to-end | A real user flow or browser API boundary is part of the behavior | Check that the browser schedules a retry after the failed request |

Choose the smallest test scope that reliably observes the result. If only an integration or browser test can protect the behavior at first, keep that test while adding focused tests as the code becomes easier to isolate. Retain the broader test when it protects an important user flow.

Unit tests usually run quickly and make rule failures easier to locate. A test involving a database, network, filesystem, or special environment may still protect important behavior, but its setup can slow feedback after each extraction. Keep it in the integration or end-to-end group that matches the repository's conventions.

## Preserve coverage when tests move

Compare the results covered by the original tests, not only test names or total test counts. A test can be renamed, split, or combined while protecting the same behavior. For every removed test, identify the result it checked and find an assertion that still observes it.

When a moved test no longer compiles, update its import to the new module. Keep its assertion focused on behavior. Do not make a private helper public only to preserve the old test import. Follow the repository's test folders, helper patterns, names, and sharing conventions.

## Keep behavior changes distinct

For a new behavior, first write a focused test that fails because the behavior is absent. Implement the requested behavior and make the test pass. Then keep that behavior change separate from structural extraction so characterization tests can continue to show that unrelated outcomes remain stable.
