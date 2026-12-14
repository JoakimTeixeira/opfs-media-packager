# Change safety and test locations

Read this guide when a refactor may affect several results, you are unsure where a test should observe the change, or the request also includes a behavior change. It shows how to identify what must stay the same and gather evidence as the code moves.

## Decide which results may change

Separate the requested change by what it intentionally changes:

| Work type | Intended change | Protect with tests |
| --- | --- | --- |
| Feature | Adds a capability or outcome | New behavior and existing behavior around it |
| Bug fix | Corrects a confirmed faulty outcome | The corrected case and unaffected neighboring behavior |
| Design refactor | Changes code structure | Existing functional results |
| Optimization | Changes resource use such as time or memory | Functional results, plus the resource measure being optimized |

A request can combine these goals. List each one separately so test results can be judged against the requested behavior. Moving code can also affect speed or memory use. Measure those effects when the change adds allocations, loops, concurrent work, storage access, or network requests on an important path.

If the request adds a feature while moving code, test the new feature separately from the refactor. The feature test first fails because the behavior is missing, then passes after the feature is added. Keep the existing behavior tests passing while you move code.

## Find the code, test, and order of work

1. **Choose the code to move.** Find the decision or responsibility that belongs in another module.
2. **Choose where a test can see the result.** Follow the code to a public result, message, saved value, or browser flow.
3. **Add a small dependency boundary only if needed.** Use a function parameter or adapter when a browser, network, or storage call blocks the test.
4. **Record current behavior.** Add tests for the results that should stay the same and confirm they pass before moving code.
5. **Move one responsibility.** Run the focused tests and review the change before moving more code.

This order keeps setup changes small and gives each one a clear purpose. Adding an adapter or parameter can alter how callers construct a service or pass data. Preserve existing function signatures when practical, then run current checks before making the larger move.

## Make the result visible to a test

Sometimes a test can run the code but cannot see an important result, such as a saved value or scheduled callback. Return the value or pass a small callback that records the action so the test can check it.

In other cases, creating the service also creates a browser API, network client, or storage connection that a unit test cannot use. Keep that setup in the existing caller or a small adapter, then pass the needed operation into the rule being tested.

This function, parameter, or adapter becomes the test boundary: the place where a test can provide a controlled operation and observe the result. Keep the boundary limited to what the test needs. Read [Dependency boundaries for TypeScript](dependency-breaks.md) when choosing how to create it.

## Follow the result to the test location

Start at the code being moved and follow its result through the application:

```text
changed decision → state or collaborator it affects → callers → observable result
```

Include asynchronous work, event handlers, subclasses, and any code that reads or changes the affected state. The compiler cannot show every runtime path. For example, a subclass with a method of the same name can change which implementation runs.

Choose a test location that observes the important results without exposing private helpers. A test through a public result can cover several internal moves. Check that the test would fail if an important result changed, and keep its setup small enough to reveal the cause.

When several methods contribute to one result, test through a public caller if it reliably detects their combined behavior. Use a unit test for one rule, an integration test for connected modules, and an end-to-end browser test when the browser flow is part of the expected behavior.

## Example: trace a Track display change

Suppose a refactor moves the rule that filters visible Topics. The rule produces an ordered list of Topic titles, and the Track table displays those titles. A unit test checks which titles remain and in what order. If the refactor also changes how the Track page turns those titles into table rows, add an integration test for that connection.

```ts
import { expect, it } from "vitest";

type Topic = { title: string; visible: boolean };

function visibleTopicTitles(topics: Topic[]): string[] {
  return topics.filter((topic) => topic.visible).map((topic) => topic.title);
}

it("keeps visible Topics in their original order", () => {
  const result = visibleTopicTitles([
    { title: "First topic", visible: true },
    { title: "Hidden topic", visible: false },
    { title: "Last topic", visible: true },
  ]);

  expect(result).toEqual(["First topic", "Last topic"]);
});
```

## Keep feedback close to each edit

Run the most focused relevant test after each small change. Fast feedback helps identify which edit caused a failure. At the repository's verification points, run broader checks and use the same commands on the original and refactored code.

Passing tests support the scenarios they run, but cannot prove every result. When a change crosses browser, network, storage, or inheritance boundaries, also review the callers, run the compiler, and compare the runtime behavior.
