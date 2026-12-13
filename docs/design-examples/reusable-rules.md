# Validate a saved segment setting

The Track page's **Parallel segments** setting controls how many video segments the Downloader may request at once. A value of 3 allows up to three segment requests at the same time. The page remembers this choice so a later visit can restore it.

When the page restores the choice, it reads the saved value as text because an HTML dropdown stores its selected option as text. The shared function `clampConcurrency` accepts a number, limits it to a whole number from 1 through 10, and returns 3 when the input is not a finite number. This keeps the same limits in effect whenever the extension reads a saved choice or prepares segment downloads.

The example shows the full path from saved text to the value shown in the page. `savedPreference` is the saved text, `allowedCount` is the checked number, and `concurrencyDropdown` is the control that displays that number.

```typescript
import { clampConcurrency } from "../../src/lib/downloads/segments.ts";

const concurrencyDropdown = document.querySelector<HTMLSelectElement>(
  "#segment-concurrency",
);

if (!concurrencyDropdown) throw new Error("Missing concurrency dropdown");

const savedPreference = "12";
const allowedCount = clampConcurrency(Number(savedPreference));
concurrencyDropdown.value = String(allowedCount);
```

Here, the sample saved text `12` becomes the number 12. `clampConcurrency` limits it to 10, and the page turns that result back into text to select the matching dropdown option. If the saved text cannot be converted to a number, the function returns 3, its default value.

`HTMLSelectElement` tells TypeScript, the language's type checker, that the selected page control has a text-valued `value` property. This connects the page-specific work to the shared numeric rule: the page converts text to a number, the rule checks the number, and the page converts the result back to text. The null check still matters because a type annotation cannot confirm that the dropdown exists in the loaded page.

Keeping the numeric rule independent from the page lets a unit test (a test of one rule by itself) check that 12 becomes 10 without opening a browser. A browser test can check the connected behaviour by saving a preference and confirming that the Track page selects the checked value. The [design guideline](../design-guidelines.md#keep-calculations-separate-from-browser-actions) explains why page actions and reusable calculations have different test scopes.
