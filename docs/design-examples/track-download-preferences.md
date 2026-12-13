# Track download preferences

When someone chooses Matroska (MKV) as the requested output format, a later Track resume should keep that selection.

A hard-coded retry format ignores the saved Track plan:

```typescript
const retryFormat = "mp4";
```

Read the saved value through the shared preference rule. It accepts a supported format and falls back when the saved value is invalid.

```typescript
import { outputFormatOrDefault } from "../../src/lib/downloads/download-preferences.ts";

const savedPlan = { outputFormat: "mkv" };
const retryFormat = outputFormatOrDefault(savedPlan.outputFormat);
```

For this saved value, `retryFormat` remains `mkv` when the Track resumes. If the saved value is unsupported, the shared rule returns the default format, MP4.

The snippet shows only the output format, while the full Track plan also stores other download preferences and unfinished Topics. Chrome session storage lets extension pages share that plan during a browser session. The [design guideline](../design-guidelines.md#keep-track-preferences-with-track-progress) explains how resume uses it.
