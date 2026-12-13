# Track scan pacing

The media server is receiving Track scan requests too quickly, so it returns Hypertext Transfer Protocol (HTTP) status code 429 to say that it received too many requests. It may also include a `Retry-After` header that tells the extension when to try again.

The sequence shows the scanner waiting before one retry. When the host returns the same limit again, scanning stops and the Topics already found remain available.

```mermaid
sequenceDiagram
  actor Person as Person using Chrome
  participant Scanner as Track scanner
  participant Host as Media host
  Person->>Scanner: Start scanning the Track
  Scanner->>Host: Request Topic information
  Host-->>Scanner: Return status 429 and optional Retry-After wait
  Note over Scanner: Wait before retrying
  Scanner->>Host: Retry the request
  Host-->>Scanner: Return status 429 again
  Scanner-->>Person: Report that scanning stopped
```

_Figure: After the host returns status 429 twice, the scanner reports that it stopped, while Topics discovered before the limit remain available._

The scan has its own retry limit, separate from retries for video downloads, because these requests affect different work. See the [Track scan guide](../track-scan.md) for other page-reading methods.
