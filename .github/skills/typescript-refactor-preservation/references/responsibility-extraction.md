# Responsibility extraction

Read this reference when a TypeScript file has unclear responsibilities, when a method is too complex to move safely, or when several copies of similar code need review. The goal is to find a small change that makes the code easier to understand while preserving the behavior callers already use.

## Understand before choosing a boundary

Read callers, tests, and related types, then sketch the path from input to visible outcome. When a file is hard to follow, group functions by:

- The decision or job they perform
- The state they read or update
- The platform API or collaborator they use
- The callers and observable results that depend on them

Write one sentence describing the module's primary purpose. If the functions form distinct groups, record what connects each group and which data crosses the boundary. Method names, private helper clusters, and fields that are read or written together are clues. Confirm them against actual call paths before creating modules.

An informal diagram or marked-up code listing can help track nesting, shared local variables, and effects. Use a disposable worktree for scratch refactoring when moving code would help reveal a boundary. Discard the experiment, record what it taught, and design the actual change from the original implementation.

## Choose the extraction step

For a large method, do not assume each visual block is independent. A local value created in one section may control a later section, and extracting it can change evaluation order or cleanup. Trace those dependencies before moving code.

Start with a small operation that has few inputs and a clear result or side effect. Extract it into a private helper in the current module when its destination is uncertain. This tests whether the behavior forms a coherent unit while keeping the module boundary stable. Move it to another module after its responsibility and required dependencies are clear.

Two arrangements can help clarify a complex method:

- A **sequence** names a group of operations that always work together.
- A **skeleton** leaves the main control flow visible and delegates detailed work to named helpers.

Choose based on which arrangement makes the existing decision flow easier to follow. Extraction is allowed to be revised when tests and new understanding reveal a better boundary.

If the method depends on many temporary values or class fields, consider a small operation object only when those values belong together for that operation. Pass the required state explicitly. Avoid converting local variables into mutable shared state solely to make them accessible to tests.

## Check repeated code by meaning

Code that looks alike may implement different rules. Before consolidating it, compare:

1. Inputs and accepted values
2. Outputs and ordering
3. Errors, defaults, and cleanup
4. Callers and the meaning each caller expects

Write tests for meaningful differences, then consolidate one small behavior at a time. Choose names that describe the shared rule. If the callers have different reasons to change or different contracts, leave their implementations separate or share only the genuinely common calculation.

### Example: share a rule while keeping caller behavior distinct

Two callers may both accept positive integers while handling invalid input differently. Extract the shared validity check only. Keep the required count's error and the optional limit's `undefined` result intact:

```ts
import { expect, it } from "vitest";

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

function requireCount(value: number): number {
  if (!isPositiveInteger(value)) {
    throw new RangeError("Count must be a positive integer");
  }

  return value;
}

function optionalLimit(value: number): number | undefined {
  return isPositiveInteger(value) ? value : undefined;
}

it("keeps each caller's invalid-input behavior", () => {
  expect(() => requireCount(0)).toThrow(RangeError);
  expect(optionalLimit(0)).toBeUndefined();
});
```

The test protects both contracts while allowing the common positive-integer rule to move. A test that checked only valid inputs would miss the difference between these callers.

## Move responsibilities safely

Before moving a method or field, inspect all callers and references, including subclasses, inherited methods, and same-named declarations. Inheritance can cause a name to resolve differently after a move even when the code compiles. Keep signatures stable where practical, and use the TypeScript compiler to locate broken imports and type mismatches.

Use the repository's formatter, tests, and automated refactoring tools for mechanical steps. Inspect tool output because a successful rename or extract operation does not prove that the correct behavior moved. After each step, run focused tests, review the diff, and confirm the behavior inventory remains covered.

Avoid a broad extraction campaign. Identify candidate responsibilities, then move only the boundary needed for the current work. A gradual sequence spreads review and regression risk across smaller changes.
