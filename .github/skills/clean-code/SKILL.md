---
name: clean-code
description: "Apply this repository's clean-code guidance when asked to write, refactor, review, or create code examples for clean code, functional TypeScript, immutable values, naming, focused functions, or control flow. Use for requests such as ‘make this cleaner’, ‘convert this class example to functions’, ‘review these examples’, or ‘split this clean-code guide into linked files without losing content’. Do NOT use as a replacement for project architecture, Object Calisthenics, testing, security, or product vocabulary guidance; consult those repository guides for their rules."
license: CC-BY-4.0
metadata:
  author: OPFS Media Packager maintainers
  version: 1.0.0
---

# Clean Code

## Purpose

Apply the repository's clean-code guidance to code changes, code examples, and clean-code documentation. Preserve the requested behavior and the full source content when the user asks for documentation restructuring.

## Overview

This skill provides a repeatable workflow for applying the complete teaching guide in `references/`, selected through `references/index.md`. It works alongside the repository's architecture, Object Calisthenics, ubiquitous-language, testing, and security instructions.

## When to Use

Use this skill when the user asks to:

- Write or refactor code for readability, focused functions, naming, control flow, immutability, or functional TypeScript.
- Convert a class-oriented example to functions.
- Review whether code examples are valid, correctly labeled, immutable, or consistent with project guidance.
- Restructure or update the clean-code guide while preserving its full content.

Do not load this skill for unrelated implementation work or as a substitute for architecture, security, testing, Object Calisthenics, or ubiquitous-language guidance.

## Quick Start

1. Read `AGENTS.md` and the clean-code references related to the request.
2. Read the Object Calisthenics profile and ubiquitous-language guide when project design or product naming is involved.
3. Apply the smallest relevant clean-code changes while preserving behavior and user-provided content.
4. Review the result against the examples, immutability rules, project instructions, and formatting requirements.

## Instructions

### 1. Establish the task and its boundaries

- Read `AGENTS.md` and follow the repository's engineering, security, architecture, and verification instructions.
- Read `references/index.md` to choose the relevant topic files before applying clean-code principles. Read the topic index and selected topic files for focused work. Read every guide file under `references/` before reorganizing the complete guide.
- For project-specific design constraints, consult `docs/object-calisthenics.md`. For product names, consult `docs/ubiquitous-language.md`. Read `docs/architecture.md` when a code change touches module or browser boundaries.
- Keep the work within the requested scope. Preserve observable behavior, existing public APIs, and established module ownership unless the user asks for a change.

### 2. Apply the repository's functional style

- In TypeScript examples and new TypeScript code, express behavior with focused functions and named data types. Keep side effects at clear boundaries and pass required operations through parameters when that clarifies dependencies.
- Prefer immutable inputs and outputs. Use `Readonly` types for compile-time protection and return updated values instead of mutating inputs. Remember that `Readonly` is shallow and compile-time only. Use `Object.freeze` when runtime freezing is appropriate; it is shallow too.
- When translating class-oriented guidance into this repository's functional TypeScript style, use data types, factory functions, strategy functions, and explicit operations. Do not treat removing a class as proof that the design follows Object Calisthenics. Check the linked project profile.
- Preserve JavaScript when retaining an original JavaScript example. Convert a class-oriented example to functions when the task asks for that conversion. Do not change an example's language without a reason in the request.
- Use full product terms such as Track, Section, and Topic in project code and tests. Preserve literal field names where an external website or browser API requires them, then translate them at the relevant adapter boundary.

### 3. Apply clean-code best practices

- Choose descriptive names. Use nouns for values and data types, verbs for functions, and clear yes-or-no names for booleans. Follow the repository's unabbreviated identifier and lint rules.
- Keep functions focused and at a consistent abstraction level. Extract decisions or related operations when a name adds useful meaning. Avoid forwarding helpers, excessive splitting, and repeated logic that make the flow harder to follow.
- Prefer clear guard clauses over deep nesting when they improve the main path. Choose positive or negative conditions based on which wording is clearer for the actual domain states.
- Make failures explicit. Use thrown errors when a failure should interrupt the normal path, or a typed result when callers should handle expected outcomes. Keep error handling at the boundary that can decide how to respond.
- Keep comments that explain legal requirements, warnings, or non-obvious rules. Remove comments that repeat code or mislead readers.
- Apply principles where they improve clarity. Do not force every function or module into a separate unit.

### 4. Handle examples and documentation

- Read the reference index and relevant topic files before editing a focused section. Before reorganizing the complete guide, read every guide file under `references/`. Preserve every existing section, paragraph, example, checklist item, and reference unless the user explicitly asks to remove content. When restructuring, account for each piece in its new location; never replace the full guide with a shorter outline.
- Keep the full teaching guide, its explanations, worked examples, and checklist in this skill's `references/` directory. Use `references/index.md` as the canonical topic index. Keep `docs/clean-code-best-practices.md` as a short link for readers browsing project documentation; do not copy guide content there.
- Do not add exercises or practice prompts to the guide. Use clearly labeled **Bad example** and **Good example** snippets for direct comparisons. Use **Illustrative example** for a concept without a quality rating and **Comparison example** for alternatives.
- Make examples meaningful and syntactically valid. Include enough implementation to show the behavior. If a snippet depends on helpers supplied by an application, state that clearly near the example. Avoid isolated braces, undefined placeholder fragments, or examples that contradict their label or explanation.
- Keep good examples compatible with the project's functional style and immutability expectations. Keep JavaScript examples as JavaScript when preserving an original JavaScript example.
- Link to `docs/object-calisthenics.md` and `docs/ubiquitous-language.md` for detailed project-specific rules. Do not copy their explanations into the clean-code guide; that guide should remain current by referencing them.

### 5. Review and verify the result

- Check that the change addresses the requested clean-code concern without altering unrelated behavior or removing source material.
- For documentation, inspect heading hierarchy, paragraphs, lists, links, inline code, and every fenced-code opening and closing marker. Keep prose continuous and avoid references to inaccessible source material or page numbers.
- Confirm that labels match the code and the surrounding explanation. Ensure functional TypeScript good examples use clear data and function boundaries, avoid mutation, and comply with Object Calisthenics.
- Run the configured formatter or relevant documentation validation when available. Run tests only when the requested code change and repository instructions call for them.
- Report what changed, what source content was preserved, and which checks were run. State any remaining limitation plainly.

## Common Use Cases

### Convert a class-oriented example

**User request:** “Convert this TypeScript class example to our functional style.”

**Expected result:** Preserve its observable behavior using a named data type and focused functions, pass side-effecting operations explicitly where useful, use immutable values, and check the Object Calisthenics profile.

### Review clean-code examples

**User request:** “Check that the good and bad examples are valid and consistent.”

**Expected result:** Compare each label with its code and prose, check syntax and helper dependencies, and confirm good examples respect the functional and immutable guidance.

### Reorganize the clean-code guide

**User request:** “Turn this guide into a skill without losing its content.”

**Expected result:** Keep every existing teaching section, explanation, example, and checklist item in the documentation. Add a concise skill that gives agents the workflow and links to the full guide and project-specific references.

## Troubleshooting

### Clean-code advice conflicts with project guidance

Follow `AGENTS.md`, the architecture guide, and the specific Object Calisthenics or ubiquitous-language profile for project rules. Update or qualify the clean-code explanation only when requested, and keep the guide's references accurate.

### A suggested helper makes an example unclear

Show the helper implementation if it is part of the design being taught. If the helper belongs to the surrounding application, say so explicitly and keep the snippet's label and prose aligned.

### A documentation edit appears to remove content

Compare the edited guide against its prior full text section by section. Restore any omitted prose, checklist item, example, or reference unless the user explicitly authorized its removal.

## Resources

- `references/index.md` — read first to choose topic files; read every guide file under `references/` when reorganizing the full guide.
- `references/naming.md` — read for variable, property, function, and type naming.
- `references/comments-and-formatting.md` — read for comment, spacing, file organization, and line-length topics; follow its links to focused pages.
- `references/functions.md` — read for the function topic index; follow its links to parameters, abstraction, splitting, and side-effect pages.
- `references/control-flow-and-errors.md` — read for the control-flow index; follow its links to conditionals, nesting, guards, strategies, and error handling.
- `references/clean-code-checklist.md` — read for a compact review checklist.
- `references/functional-design.md` — read for the design topic index; follow its links to data types, strategies, cohesion, the Law of Demeter, SOLID principles, and related language references.
- `references/abstraction-levels.md` and `references/abstraction-boundaries.md` — read for abstraction levels and boundaries within functions.
- `references/capability-based-design.md`, `references/data-and-behavior.md`, and `references/responsibility-and-cohesion.md` — read for functional design strategies and responsibility boundaries.
- `references/comments.md`, `references/vertical-formatting.md`, and `references/horizontal-formatting.md` — read for focused guidance on comments and source layout.
- `references/control-structures.md`, `references/errors.md`, and `references/positive-checks.md` — read for focused guidance on conditions, errors, and positive checks.
- `references/function-splitting-and-side-effects.md` and `references/parameters-and-focused-functions.md` — read for focused guidance on function decomposition, side effects, and parameters.
- `docs/object-calisthenics.md` — read when a code or example change must follow the repository's Object Calisthenics profile.
- `docs/ubiquitous-language.md` — read when naming or describing product concepts.
- `docs/architecture.md` — read when a code change may cross module, browser API, network, or storage boundaries.
- `AGENTS.md` — read before repository work for binding project instructions.
