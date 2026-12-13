# Object Calisthenics profile

Object Calisthenics is a set of exercises for keeping code focused, with product concepts and decisions that readers can recognize. TypeScript declarations show the values a function accepts and returns, while its type checker flags mismatches before the extension is built. The [shared calculation example](design-guidelines.md#keep-calculations-separate-from-browser-actions) shows how a named rule separates a saved setting from a page control.

For example, the Track page reads the saved **Parallel segments** setting, and the shared `clampConcurrency` function limits it to a supported number. That named function gives the rule one clear owner, and a unit test can check it without opening the Track page. The [worked example](design-guidelines.md#keep-calculations-separate-from-browser-actions) shows the setting moving from saved input to validated dropdown value.

| Principle                    | Use it this way                                                                                 | Example in this extension                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Keep nesting shallow         | Return early when an input cannot continue, then keep the main path easy to follow.             | Reject a malformed page message before processing its media address.       |
| Avoid `else` branches        | Return from the handled case and let the next valid case continue below it.                     | Handle a cancelled Topic before recording a completed Topic.               |
| Name related values          | Group values that describe one product concept in a named type.                                 | A Track download plan groups its Topic selection and download preferences. |
| Give each list an owner      | Keep a list with the record that controls its meaning and updates.                              | A scan result groups the discovered Topics that the Track page displays.   |
| Keep decisions visible       | Split a long call chain when it hides a validation, choice, or browser action.                  | Validate a media address before applying a temporary request permission.   |
| Use product names            | Name values after Track, Section, Topic, video stream, subtitle, or companion document.         | Use `topic` for a Track entry in internal code and tests.                  |
| Keep modules focused         | A module groups related code for one capability. Put one operational purpose in each function.  | Keep Track scan pacing separate from download queue decisions.             |
| Control shared changes       | When scan tasks finish at different times, send their results through one ordered update queue. | This prevents a later Topic update from erasing an earlier one.            |
| Give results explicit fields | Name the values a caller needs to read or validate.                                             | A Track scan result exposes its status and discovered Topics.              |

Some syntax checks can be automated by a linter, a tool that flags code patterns and style problems. A linter cannot decide whether a type groups the right values or whether two modules have clear responsibilities. Review those design choices with the [architecture guide](architecture.md) and check the names against the [glossary](ubiquitous-language.md).
