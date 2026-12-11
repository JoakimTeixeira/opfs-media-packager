# Track page adapters

**Scenario:** Two sites use the same topic route on different hosts. The page-reader selection should work for both sites.

Incorrect illustrative example. A hard-coded host rejects an equivalent track on another domain.

```ts
const supported = new URL(pageUrl).hostname === "media.example";
```

Better example. Run the following TypeScript from the project root with the documented Node.js version. Both fictional URLs select the same track reader.

```ts
import { trackAdapterId } from "./src/lib/track/track-adapters.ts";

trackAdapterId("https://media.example/c/topic/sections/1/lessons/2");
// "sidebar-track"
trackAdapterId("https://learning.example/c/topic/sections/1/lessons/2");
// "sidebar-track"
trackAdapterId("https://media.example/about");
// null
```

A matching route selects a reader. The page still needs compatible track content.
