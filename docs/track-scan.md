# Track scan

A track scan finds topics, streams, subtitles, and companion documents. It starts with a signed-in page request. A hidden same-site frame is used when a page must render its data. A minimized worker window is available for the small group of pages that need a complete tab environment.

**Track scan: how unresolved topics move through fallback methods**

```mermaid
%%{init: {"flowchart": {"curve": "linear"}}}%%
flowchart TD
  Start["Person selects Scan"] --> Request["Request topic data using the signed-in page"]
  Request --> Limited{"Repeated host rate limit?"}
  Limited -->|"Yes"| Pause["Stop scanning and keep topics already found"]
  Limited -->|"No"| Pending{"Topics still unresolved?"}
  Pending -->|"Yes"| Frame["Try a hidden same-site frame"]
  Frame --> Remaining{"Topics still unresolved?"}
  Remaining -->|"Yes"| Window["Try a minimized worker window"]
  Remaining -->|"No"| ReviewFrame["Show discovered topics for review"]
  Pending -->|"No"| ReviewRequest["Show discovered topics for review"]
  Window --> ReviewWindow["Show discovered topics for review"]
```

The scan can discover some topics at each stage. The minimized window is used only when the earlier methods leave topics unresolved and a full tab environment is needed. The diagram summarizes the fallback order and does not show every error path.

The page request path reserves slots at least 550 milliseconds apart. It uses the server's `Retry-After` delay within a bounded range of 1.5 to 15 seconds. HTTP 429 means the host received too many requests. HTTP 503 means the host is temporarily unavailable. A second consecutive rate-limit response stops this scan and keeps items already found. Download requests use a separate retry policy.

Page adapters in `src/lib/` are selected from stable route and page structures. They do not depend on website names.
