# Clean Code Best Practices

This guide presents practical clean-code principles for writing readable, maintainable software. Use the topic index below to find guidance for the task at hand.

## Project guidance

This guide covers general clean-code principles and functional TypeScript examples. The [Object Calisthenics profile](object-calisthenics.md) is the reference for applying the project’s design rules. The [ubiquitous language guide](ubiquitous-language.md) is the reference for the product terms and their meanings. Use those guides for the current project-specific details.

Agents applying these principles during code or example work should follow the [clean-code skill](../.github/skills/clean-code/SKILL.md), which directs them to relevant topic files. The linked files preserve the full teaching guide, worked examples, and checklist.

## Example conventions

Examples use four labels: **Bad example** identifies a readability or design problem, **Good example** shows a recommended approach, **Illustrative example** shows a concept without rating it, and **Comparison example** presents alternatives for discussion.

These examples avoid mutating input values, use readonly TypeScript types or frozen JavaScript records where appropriate, return updated values, and keep side effects explicit at function boundaries. TypeScript `Readonly` prevents property reassignment during type checking. It does not freeze values at runtime, and it is shallow.

JavaScript `Object.freeze` applies at runtime but is also shallow. The code blocks are teaching snippets: some call helper functions supplied by the surrounding application, so they are not all standalone programs.

## Browse by topic

Choose the file that matches the clean-code question. The topic files retain the complete explanations, examples, and checklist from the former single-file guide.

| If you need guidance about…                                                            | Read                                                             |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Naming variables, properties, functions, and types                                     | [Naming](clean-code/naming.md)                                   |
| Comments, blank lines, file organization, and line length                              | [Comments and formatting](clean-code/comments-and-formatting.md) |
| Parameters, function size, abstraction levels, splitting, and side effects             | [Functions](clean-code/functions.md)                             |
| Conditions, nesting, guards, strategies, and errors                                    | [Control flow and errors](clean-code/control-flow-and-errors.md) |
| Data shapes, functional strategies, cohesion, the Law of Demeter, and SOLID principles | [Functional design](clean-code/functional-design.md)             |
| A compact review of the full guide                                                     | [Clean-code checklist](clean-code/clean-code-checklist.md)       |

Read only the topic files needed for a focused task. Read all topic files when you need the full guide or plan to reorganize its content.
