# Clean code checklist

## Naming

- Use descriptive and meaningful names.
- Name variables and properties with nouns or short adjective phrases.
- Name functions with verbs or short adjective phrases.
- Use nouns for types and data shapes, and verbs for functions that create or transform values.
- Be as specific as necessary and possible.
- Use yes-or-no questions for booleans, such as `isValid`.
- Avoid misleading names.
- Be consistent with naming, such as choosing `get...` or `fetch...` and using that pattern consistently.

## Comments and formatting

- Avoid comments that merely repeat what clear code already says.
- Keep useful comments, including legal notices, warnings, explanations for hard-to-read expressions such as regular expressions, and limited TODO notes.
- Keep related concepts close together with vertical spacing, and separate unrelated concepts with blank lines.
- Write code from top to bottom. Place called functions below calling functions when possible.
- Avoid long lines. Break long statements into shorter lines.
- Use indentation to express scope.

## Functions

- Limit the number of function parameters. Fewer parameters are easier to read and pass correctly.
- Consider grouping related parameters into one object, dictionary, or array.
- Keep functions small and focused on one purpose.
- Keep operations in the function body one abstraction level below the level implied by the function name.
- Avoid mixing abstraction levels within a function.
- Avoid redundant splitting that makes the flow harder to follow.
- Follow DRY (Don't Repeat Yourself).
- Avoid unexpected side effects.

## Control flow and errors

- Prefer positive checks when they make the condition clearer.
- Avoid deep nesting.
- Consider guard statements that return early when the main path cannot continue.
- Consider strategy functions and factory functions when several variants need shared operations.
- Extract control structures into separate functions when that gives the decision a clear name.
- Use thrown errors or typed result values intentionally. Avoid numeric status codes when they make failure handling harder to understand.

## Data and function design

- Use named data types for product values, and use functions for behavior.
- Keep functions focused on a single responsibility and group related operations with high cohesion.
- Follow the Law of Demeter by avoiding long chains through nested data, such as `customer.lastPurchase.date`.
- Apply SOLID principles to function contracts and module boundaries where they improve clarity.
- Use the Single Responsibility Principle and Open-Closed Principle to keep functions and modules focused and extension points explicit.
