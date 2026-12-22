import { isDirectVideoUrl } from "../lib/media/stream-identity.ts";
import { safeMediaUrl } from "../lib/security/security.ts";

function directVideoSource(
  source: string | null,
  pageUrl: string,
): string | null {
  if (!source) {
    return null;
  }

  try {
    const url = safeMediaUrl(new URL(source, pageUrl).href);

    return url && isDirectVideoUrl(url) ? url : null;
  } catch {
    return null;
  }
}

export function collectPageDirectVideos(
  root: ParentNode,
  pageUrl: string,
): string[] {
  const urls = new Set<string>();

  for (const video of root.querySelectorAll("video")) {
    const sources = [
      video.currentSrc,
      video.getAttribute("src"),
      ...[...video.querySelectorAll("source[src]")].map((source) =>
        source.getAttribute("src"),
      ),
    ];

    const url = sources
      .map((source) => directVideoSource(source, pageUrl))
      .find(Boolean);

    if (url) {
      urls.add(url);
    }
  }

  return [...urls];
}

export function createDirectVideoReporter(hiddenHelperFrame: boolean) {
  const reported = new Set<string>();

  async function report(force = false): Promise<void> {
    if (globalThis.top !== globalThis.self || hiddenHelperFrame) {
      return;
    }

    const pageUrl = location.href;

    await Promise.all(
      collectPageDirectVideos(document, pageUrl).map(async (url) => {
        const key = `${pageUrl}|${url}`;

        if (!force && reported.has(key)) {
          return;
        }

        reported.add(key);

        try {
          const response = await chrome.runtime.sendMessage({
            type: "page-direct-video",
            url,
          });

          if (!response?.ok) {
            reported.delete(key);
          }
        } catch {
          reported.delete(key);
        }
      }),
    );
  }

  return report;
}
