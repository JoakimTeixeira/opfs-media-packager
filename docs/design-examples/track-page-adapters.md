# Track page adapters

Two fictional learning sites expose the same Track layout at different web addresses. The extension classifies a supported page by its secure web address and route pattern, then uses that route family while scanning.

## How route classification fits into a Track scan

The diagram shows the adapter boundary in this extension. Route classification identifies a supported Track page and its route family. The background coordinator then follows the matching scan path, receives page or API details, and validates those details before adding Topics and resources to the scan results.

```mermaid
flowchart TD
  Address["Secure page address"] --> Classify["Classify its path pattern"]
  Classify --> Family{"Which supported route family matches?"}
  Family -->|"/courses/ path"| Api["API Track route"]
  Family -->|"/c/.../sections/.../lessons/... path"| Sidebar["Sidebar Track route"]
  Family -->|"No supported path"| Reject["Do not start a Track scan"]
  Api --> Scan["Background coordinator follows the matching scan path"]
  Sidebar --> Scan
  Scan --> Details["Read Track, Topic, and resource details"]
  Details --> Validate["Validate page sender and resource details"]
  Validate --> Results["Add valid Topics and resources to scan results"]
```

_Figure: The route classifier selects a supported scan path, while message and resource checks decide which discovered Topics can enter the scan results._

The route family helps the coordinator choose how to handle scan and media requests. A matching path does not prove that the page loaded correctly, so the coordinator still checks message senders and resource details before using them. The [Track scan guide](../track-scan.md) explains how page information is collected and how fallback readers work.

## Why classify the route instead of the website host

Checking only the website name rejects the second address even though both paths have the same Track page structure. The route classifier recognizes the path shape across supported domains:

```typescript
import { trackAdapterId } from "../../src/lib/track/track-adapters.ts";

const firstPage = "https://learning.example/c/program/sections/one/lessons/two";
const secondPage = "https://classes.example/c/program/sections/one/lessons/two";
const unrelatedPage = "https://learning.example/about";

trackAdapterId(firstPage); // "sidebar-track"
trackAdapterId(secondPage); // "sidebar-track"
trackAdapterId(unrelatedPage); // null
```

The shared function `trackAdapterId` returns a route-family name for a supported secure address. It returns `api-track` for a `/courses/` route, `sidebar-track` for the supported `/c/...` routes, and `null` for an unrelated page.

The route names come from external page formats, but scan results use the extension's terms **Track** and **Topic**. Selecting a route family only identifies which scan path to follow. The scan must still find and validate the actual Track and Topic information.

See the [design guideline](../design-guidelines.md#select-page-readers-from-page-structure) for the validation rule.
