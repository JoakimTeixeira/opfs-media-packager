# Media access and credentials

A page sends the extension a web address for a video. The address can point to an unrelated server or contain a temporary token, so the extension checks it before requesting media.

```mermaid
flowchart TD
  Page["Source page sends media details"] --> Sender["Check which page sent the message"]
  Sender --> Address["Validate the media web address"]
  Address --> Allowed{"Is this request allowed?"}
  Allowed -->|"No"| Reject["Reject the request"]
  Allowed -->|"Yes"| Permission["Apply temporary permission to the selected media request"]
  Permission --> Request["Send through the signed-in page when the host requires it"]
```

_Figure: The extension checks the message sender and media address before applying a temporary permission to the selected media request._

Some hosts require a request to use the signed-in page and its session, or to include the page's referrer, the web address that identifies where a request came from. When needed, a temporary permission authorizes only the selected media request for the time it takes to send it.

The extension does not export cookies, small browser records that keep someone signed in, or access tokens, temporary values that grant access to media. A host can still reject a request or a temporary token can expire, so the [security requirements](../../SECURITY.md) describe the checks at each boundary.
