---
name: typescript-refactor-preservation
description: Guides safe extraction of oversized or tightly coupled TypeScript modules while preserving observable behavior. Use when someone asks to split large TypeScript files, enforce a file-size limit, or refactor legacy TypeScript without changing application behavior. Do NOT use for feature work, formatting-only changes, or ordinary code review.
license: CC-BY-4.0
metadata:
  author: Joakim Teixeira
  version: 1.0.0
---

# TypeScript Refactor Preservation

## Purpose

Use this workflow to divide a large TypeScript module into smaller modules while keeping the results that callers and users can observe. Those results include browser messages, saved files, page updates, and error responses.

The steps first identify which code should move and where a test can observe its result. They then record the current behavior before moving one responsibility at a time. This order helps keep a structural refactor from changing application behavior by accident.

## When to Use

Use this skill when a request asks you to split a large or tightly connected TypeScript module, apply a file-size limit, or reorganize legacy TypeScript while preserving its observable behavior. It also applies when a refactor moves tests and you need to confirm that their behavior coverage remains intact.

Do not use it for feature work, formatting-only changes, or a code review that does not include a refactor.

## Quick Start

1. List the results the refactor must preserve, then identify the modules and callers involved.
2. Choose a test that can observe each important result and record what the original code does.
3. Move one responsibility at a time, running focused tests and the compiler after each move.
4. Compare the original and refactored behavior with the same checks and environment.
5. Report the evidence and any behavior that remains unverified.

Follow the detailed workflow below for guidance on each step.

## Overview

The diagram shows the order of the work. First establish which results must remain stable and make sure tests can observe them. Then record the original behavior, make a small structural change, and check its result before continuing. If a check fails, investigate that edit before moving more code.

```mermaid
flowchart TD
  A["Classify the requested change"] --> B["Separate behavior changes from code movement"]
  B --> C["Choose the code to move and trace its effects"]
  C --> D["Choose where a test can observe the result"]
  D --> E{"Can current tests observe the result?"}
  E -->|"No"| F["Add the smallest testable boundary"]
  F --> G["Record current behavior"]
  E -->|"Yes"| G
  G --> H{"Do the tests pass on the original code?"}
  H -->|"No"| I["Check the existing behavior and test setup"]
  I --> G
  H -->|"Yes"| J["Make one structural edit"]
  J --> K["Run focused tests and the compiler"]
  K --> L{"Do the checks pass?"}
  L -->|"No"| M["Inspect and correct the latest edit"]
  M --> J
  L -->|"Yes"| N{"Is another extraction needed?"}
  N -->|"Yes"| J
  N -->|"No"| O["Compare both revisions and report evidence"]
```

_Figure: The workflow records what the original code does, moves one responsibility at a time, and checks each change before comparing the completed refactor._

## Reference index

| Reference | Read when |
| --- | --- |
| [Change safety and test locations](references/change-safety-and-test-points.md) | The refactor may affect several results, the right place for a test is unclear, or the request also changes behavior. |
| [Characterization tests](references/characterization-tests.md) | You do not know what the current code returns, important behavior lacks tests, or tests move with code. |
| [Responsibility extraction](references/responsibility-extraction.md) | You cannot yet explain what a large module does or which part should move, or similar code may have different meanings. |
| [Dependency boundaries for TypeScript](references/dependency-breaks.md) | A browser, network, storage, or library call prevents a focused test, and you need a small way to control that call. |

## Instructions

### 1. Choose what should move

First classify the request as a feature, bug fix, design refactor, or optimization. A design refactor changes code structure while preserving results. An optimization keeps the same results while intentionally changing resource use, such as time or memory. If the request combines these goals, list them separately so each test can show which result should change and which should stay the same.

Read the module and its tests. In this repository, use the [project map](../../../docs/project-map.md) to find the code and tests that own the behavior. Read the [architecture guide](../../../docs/architecture.md) if the move affects how page readers, extension pages, browser storage, or network requests connect. List the results that must stay the same, such as message names, message fields, ordering, timing, browser calls, stored keys, filenames, and errors. This list defines what the refactor must preserve.

For a large module, sketch its possible responsibilities before moving code. Group methods by the job they do, note which state they read or change, and identify browser or library calls that other code depends on. Write the module's main job in one sentence. If the relationships are hard to follow, trace one method from its callers through the values and actions it affects to the result someone can observe. Use that trace to choose a focused group of code. Move only the responsibility needed for the current request.

If similar code appears in several places, compare its inputs, outputs, error handling, and callers before treating it as one responsibility. Add coverage for meaningful differences, then consolidate it in a separate small step when the behavior is understood.

If the structure remains unclear, make a temporary worktree (a separate local checkout) and try a small extraction there. Use the experiment to test your understanding, then discard it. New evidence may reveal a better boundary, so do not treat the experiment as the final design.

Record the current commit and any existing local changes. Keep application code, tests, documentation, generated files, and configuration changes separate when they serve different goals. Preserve caller-facing function and method signatures unless the request requires changing them.

Check the requested file-size rule against repository conventions. Decide whether it covers production code, tests, or both, then configure the linter (the automated checker for code rules) for that scope. Use the limit to find responsibilities that can be clearer. Do not split code that belongs together just to meet a number.

If the user requests repository edits but no checkout or relevant files are available, say what access is missing and give the safe next steps that can be determined from the request. Do not claim to have edited files or run checks that were unavailable.

### 2. Choose where a test can see the result

Choose a test location where the result of the code movement can be observed. Start with a public method or user flow if it shows the connected behavior. This can cover several internal changes without exposing private methods or adding extra dependencies for tests.

Use a unit test for one rule, an integration test for connected modules, and an end-to-end test for behavior that depends on a real browser flow. Choose the smallest test that still observes the result. If only a browser-level test can cover a tangled area today, keep it as protection while you add focused tests as the code becomes easier to test.

When an adapter wraps a platform or third-party library, preserve the library's error, timing, and data-conversion behavior at that boundary. Test pure application rules at unit scope and test the adapter's connection to its caller at integration scope when that wiring changes.

If a browser, network, storage, or library call prevents a focused test, add the smallest dependency boundary that lets the test control that call. For example, pass a timer function into a rule while keeping the real timer in the production caller. Keep this setup change small, preserve caller behavior, and run the existing checks before extracting more code.

Read [Dependency boundaries for TypeScript](references/dependency-breaks.md) when you need more examples of these boundaries. This example lets a unit test record the scheduled delay without waiting for real time:

```ts
type Schedule = (callback: () => void, delayMs: number) => void;

function scheduleRetry(run: () => void, schedule: Schedule): void {
  schedule(run, 250);
}
```

The unit test supplies a schedule function that records the callback and delay, then checks that the delay is `250`. The production caller supplies a function that uses the existing timer API. The rule is testable without changing how the application schedules timers.

### 3. Record current behavior before refactoring

Run the relevant tests on the original code and record the commands and results. Add characterization tests for important behavior that lacks coverage. A characterization test records what the code does today, even when the result is surprising. The finished test must pass before you start moving code. If you do not know the result, temporarily write an assertion that reveals it in the test output. Replace that guess with the observed value, then rerun the test against the original code. Do not leave the exploratory assertion failing.

For a refactor, characterization tests pass before code moves and stay green after each step. For a requested behavior change, use a separate red-green cycle. First make a focused test fail because the new behavior is missing, then implement the change and make that test pass before continuing with structural work.

Choose tests by tracing what the moved code can affect. Cover the main result, affected branches, failures, cleanup, and important boundary values. Include rules that must remain true as state changes over time. Name tests after the results they check and follow the repository's test and helper conventions. Do not expose private methods only to make a test possible.

When a test moves with its code, compare the old and new test lists by behavior, not just by test name. Restore any missing scenario at the narrowest test scope that can observe it. Use fictional examples and the project's domain terms.

If the recorded behavior looks wrong, treat it as a possible bug rather than a rule to preserve forever. Check the intended result before changing it. If the task includes the bug fix, give it a separate red-green test. If the task only asks for a refactor, preserve the current result and report the suspected bug separately.

If a refactor appears to cause a regression, run the focused test on the original and refactored code. When the refactor caused the problem, the test should pass on the original code and fail on the refactored code. Fix the regression, then confirm that the test passes and nearby behavior remains covered.

If current tests cannot observe the result, create the smallest boundary needed to make it visible. Use an existing public caller, a function parameter, or a narrow adapter when possible. Choose based on the actual dependency because no single technique fits every design. Keep the boundary change separate, preserve existing signatures where practical, and run current checks before adding characterization coverage. If a method move changes a signature, inspect every caller and subclass. If tests remain impossible, make only a small structural move and report that the evidence for unchanged behavior is limited.

Keep the new boundary as a separate setup change. Once a test can observe the behavior, record the current result and confirm the characterization test passes before moving the larger responsibility. This gives the refactor a known starting point.

### 4. Refactor in small, single-goal steps

For each edit, state whether it changes application behavior or only code structure. Move one related responsibility at a time. For a very long method, first extract a small operation into the same module. Move it into a separate module after its purpose and required inputs are clear. After each edit, compile the code, run focused tests, and inspect the diff. Check conditions, defaults, the order of tasks that finish later, event registration, cleanup, and message fields. If a tool moves or renames code, inspect its result because a successful edit does not prove that the correct behavior moved.

Functional equivalence does not guarantee identical performance. If an extraction changes allocation, iteration, concurrency, storage, or network activity on a resource-sensitive path, compare the relevant resource behavior and report that evidence separately.

Keep browser, network, and storage calls at their existing boundary. Pass a dependency into extracted code when that makes the call easier to see and test. Do not add a new public method only for a unit test. The TypeScript compiler can find broken imports and type mismatches, while tests check what the application does at runtime. When moving a method from a class, check subclasses for methods with the same name because inheritance can change which method runs even when the code compiles.

Keep feature changes, unrelated cleanup, documentation rewrites, and generated files out of a refactor change. When another engineer is available, review dependency changes and high-risk boundaries together. Otherwise, make those changes especially small and compare them with the behavior list before continuing. If an extraction reveals a clearer boundary, revise that small step. Keep the existing behavior tests passing throughout.

### 5. Compare the completed refactor

Run the same build and relevant test commands on the original and refactored code. When both versions need to run side by side, use a separate worktree (a second local checkout) at the original commit. Keep dependency versions and environment settings the same. On the refactored code, also run lint, type checking, language checks, and the repository's quality checks.

Compare test coverage by behavior, not only by test name. When tests move with code, confirm that each original scenario still has an assertion at an appropriate scope. Review application code separately from documentation and test organization. Mutation testing changes code deliberately to check whether tests detect the fault. It can reveal weak assertions, but it does not replace characterization tests or code review.

Passing tests provide evidence for the cases they run. They do not prove every possible behavior. If an original test fails, coverage is missing, or the refactor changes a result without an explicit reason, investigate before describing the refactor as behavior-preserving.

Use the configured lint rule to check the file-size limit. Inspect the final diff and working tree for generated files and unrelated changes. Report the commands you ran, their results, any intended behavior changes, and what the comparison could not verify.

## Common Use Cases and Examples

### Example 1: Split a large background worker

Someone asks to split a background worker into modules under 400 lines while keeping its behavior. Before editing, the agent maps the worker's responsibilities and checks which tests observe event registration, message routing, storage, and probe scheduling. The agent adds any missing characterization test and confirms it passes on the original code. Then the agent moves one responsibility at a time, running focused tests after each move and checking the file-size rule when the extraction is complete.

The background worker now coordinates smaller modules. Tests continue to cover its existing browser behavior, and the linter enforces the agreed production-file limit.

### Example 2: A test disappeared during extraction

Someone asks whether a refactor is safe after the test count drops. Compare the old and new tests by the behavior each one checks. For every removed test, find out whether its behavior has another assertion. Restore missing coverage at the smallest test scope that can observe the result. Confirm the restored test passes on the original code, then run it on the refactored code.

This comparison explains whether tests moved or disappeared and confirms that each important original behavior still has coverage.

### Example 3: Verify behavior before recording the result

Someone asks whether a TypeScript refactor behaves like the original version. Identify the user-visible results and test locations first. Confirm the characterization tests pass on the original code, then move one responsibility at a time while keeping them green. Build and test both versions with the same commands, compare browser flows, and inspect runtime changes. Report the flows and checks that support the conclusion, along with anything that remains unverified.

The report should state what the available evidence shows. Passing checks support the scenarios they ran, but do not prove every possible behavior.

### Example 4: Test a rule that calls a browser API

Someone cannot check a retry delay because the helper calls the browser timer directly. The example below passes a scheduling function into the rule so the unit test can record the requested delay without waiting. A unit test checks one rule in isolation. An integration or browser test can separately check how the real timer connects to the application.

```ts
import { expect, it } from "vitest";

type Schedule = (callback: () => void, delayMs: number) => void;

function scheduleRetry(run: () => void, schedule: Schedule): void {
  schedule(run, 250);
}

it("schedules one retry after 250 milliseconds", () => {
  const scheduledDelays: number[] = [];
  const schedule: Schedule = (_callback, delayMs) => {
    scheduledDelays.push(delayMs);
  };

  scheduleRetry(() => undefined, schedule);
  expect(scheduledDelays).toEqual([250]);
});
```

Before changing the helper, confirm the current delay on the original code. Keep the production caller connected to the existing browser timer, and run the characterization test against both original and refactored code.

## Troubleshooting

### A command fails on the original code

Check whether the command also fails on the refactored code. Confirm the runtime version, locked dependencies, browser setup, and environment variables match. Record an existing failure separately and do not attribute it to the refactor without evidence.

### A moved test no longer compiles

Update imports to the new module boundary and keep assertions focused on observable behavior. Do not export internal implementation details solely to preserve the old test import path.

### The line limit causes many tiny modules

Review whether the limit includes tests or generated code and whether a shared cohesive responsibility was split. Keep cohesive operations together when they remain under the agreed limit. Adjust the boundary only through the repository's documented convention and lint configuration.

### Browser tests are unavailable

Run the documented browser setup if permitted. If the browser environment cannot be prepared, report the missing evidence and avoid a definitive equivalence claim.

## Best Practices

Before describing a refactor as behavior-preserving, make sure the final review can answer these questions:

- Did the original and refactored code run with the same relevant checks and environment?
- Does every moved test still assert an important result at a suitable test scope?
- Did the comparison cover errors, cleanup, ordering, and resource-sensitive behavior where relevant?
- Does the report distinguish verified behavior from behavior that the available checks could not exercise?

## Resources

- [Working Effectively with Legacy Code by Michael Feathers](https://www.oreilly.com/library/view/working-effectively-with/0131177052/) explains how to change code that lacks reliable tests, record its current behavior, and refactor it safely.
