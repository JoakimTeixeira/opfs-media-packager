# Extension messaging and security boundaries

If you have never built a Chrome extension, think of it like a secure apartment building:

- The **open website tab** is a visitor in the lobby. It holds zero building keys.
- The **content script** slides written notes under the office door describing what is on the page.
- The **background service worker** is the building manager holding the master keys (browser permissions).

The manager never blindly obeys a note from the lobby. Every note is checked for **who sent it** and **what it asks for** before any key is used.

## Chrome Manifest V3 contexts

OPFS Media Packager follows Chrome's **Manifest V3 (MV3)** extension model, which splits code into separate contexts that cannot touch each other's memory. They talk only by passing JavaScript Object Notation (JSON) messages. For short official intros, see [Chrome: Message passing](https://developer.chrome.com/docs/extensions/develop/concepts/messaging) and [Chrome: Extension service workers](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers).

| Context                       | Role in plain English                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Signed-in website tab         | Runs the website itself and its Document Object Model (DOM, the page's element tree). It has zero extension permissions.                   |
| Content script and probe      | Reads the open page and observes its media requests, then sends plain messages to the background service worker.                           |
| Background service worker     | Coordinates scans, checks incoming messages, and calls Chrome permissions. Chrome pauses it when idle and wakes it when a message arrives. |
| Extension pages               | Shows the popup, the Track review table, and the Downloader progress User Interface (UI).                                                  |
| Browser storage and Downloads | Keeps active Track progress in Chrome session storage, temporary video chunks in private extension storage, and final files in Downloads.  |

Because Chrome can pause an idle service worker at any moment, important progress is saved in browser storage rather than relying on variables staying alive in memory.

## Checking every message at the boundary

Anything arriving from a website tab or a server is **untrusted input**: it might be broken, stale, or crafted by an attacker. The service worker checks both sender identity and every field before fetching media or changing browser rules.

```mermaid
sequenceDiagram
  participant Page as Website tab or content script
  participant Worker as Background service worker
  participant DNR as Temporary Chrome header rule
  participant Host as Media host
  Page->>Worker: Send message with a media URL
  Worker->>Worker: Verify sender identity, frame, and page origin
  Worker->>Worker: Reject invalid or private URLs
  alt Check fails
    Worker-->>Page: Ignore request safely
  else Check passes
    Worker->>DNR: Add temporary Referer rule for this exact URL
    Worker->>Host: Fetch media using Chrome's signed-in session
    Host-->>Worker: Media response
    Worker->>DNR: Remove temporary rule immediately
  end
```

_Figure: Messages pass sender and URL checks before the background worker adds a temporary header rule, fetches media using Chrome's session, and cleans up the rule._

## Example 1: why a temporary header rule is needed

Many video hosts check the Hypertext Transfer Protocol (HTTP) `Referer` header to confirm a request came from their Track page. Browsers forbid JavaScript `fetch()` from setting `Referer` directly (see [MDN: Forbidden request header](https://developer.mozilla.org/en-US/docs/Glossary/Forbidden_request_header)).

Side-by-side comparison of what happens with and without a temporary [Chrome: declarativeNetRequest API](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest) (DNR) session rule:

```text
Without a DNR session rule:
  fetch(videoUrl, { headers: { Referer: trackPageUrl } })
  -> Browser silently strips Referer header
  -> Media host replies: HTTP 403 Forbidden

With a temporary DNR session rule:
  1. Register in-memory rule scoped to this exact videoUrl
  2. Browser attaches Referer automatically on the request
  3. Media host replies: HTTP 200 OK
  4. Delete the rule immediately so no other tab is affected
```

## Example 2: stopping local-network attacks (SSRF)

**Server-Side Request Forgery (SSRF)** happens when an attacker tricks a privileged program into requesting an internal address it should never reach, such as a router admin panel or a service running on `127.0.0.1` (your own computer). Read [Cloudflare: What is SSRF?](https://www.cloudflare.com/learning/security/threats/server-side-request-forgery/) for a short plain-English overview.

Unsafe snippet (do not copy):

```typescript
// UNSAFE: trusts any URL sent in a message
async function handleDownloadUnsafe(message: { url: string }): Promise<void> {
  await fetch(message.url);
}
```

Validated snippet (allows only remote HTTP/HTTPS URLs without credentials or local addresses):

```typescript
// Validated: rejects non-objects, non-HTTP(S) schemes, credentials, and local hosts
function validateRemoteUrl(rawMessage: unknown): string | null {
  if (typeof rawMessage !== "object" || rawMessage === null) {
    return null;
  }

  const candidate = (rawMessage as { url?: unknown }).url;

  if (typeof candidate !== "string" || !URL.canParse(candidate)) {
    return null;
  }

  const parsed = new URL(candidate);
  const isRemoteHttp =
    parsed.protocol === "https:" || parsed.protocol === "http:";
  const isLocal =
    parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";

  return isRemoteHttp && !parsed.username && !isLocal ? parsed.href : null;
}

validateRemoteUrl({ url: "http://127.0.0.1:8080/internal" }); // null
validateRemoteUrl({ url: "https://media.example/video.m3u8" }); // "https://media.example/video.m3u8"
```

In production, validation also rejects addresses pointing to your own machine (`localhost`, `127.0.0.1`, or IPv6 loopback `[::1]`), local network names (`.local`), and private home or office network addresses (such as `192.168.x.x`, `10.x.x.x`, `169.254.x.x`, or `172.16.x.x` through `172.31.x.x`). Note that passing validation only proves the address is safe to request. The media host still decides whether your signed-in session is allowed to download it.

**Next in onboarding:** [Track scan](track-scan.md). See also [Security requirements](../SECURITY.md) for the full boundary policy and [Project map](project-map.md) when you are ready to browse the code.
