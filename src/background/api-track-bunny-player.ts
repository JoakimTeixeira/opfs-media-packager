import { isApiTrackPage } from "../lib/track/track-adapters.ts";
import { isBunnyPlayerUrl } from "../lib/media/embed-player-url.ts";
import { safeMediaUrl, validTabId } from "../lib/security/security.ts";

const BUNNY_VIDEO_ID =
  /\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;

/** Runs inside an existing Topic frame and finds its matching player. */
export async function readBunnyPlayerInFrame(videoId: string): Promise<string> {
  const waitMilliseconds = 3000;
  const pollIntervalMilliseconds = 200;
  const deadline = Date.now() + waitMilliseconds;

  while (Date.now() < deadline) {
    const player = Array.from(
      document.querySelectorAll<HTMLIFrameElement>(
        'iframe[src*="mediadelivery.net/embed/"]',
      ),
    )
      .map((candidate) => new URL(candidate.src))
      .find(
        (candidate) =>
          /^(?:player|iframe)\.mediadelivery\.net$/i.test(candidate.hostname) &&
          candidate.pathname
            .toLowerCase()
            .endsWith(`/${videoId.toLowerCase()}`),
      );

    if (player) {
      return player.href;
    }

    await new Promise((resolve) =>
      setTimeout(resolve, pollIntervalMilliseconds),
    );
  }

  return "";
}

/** Runs in the source page and reads the player address rendered for this video. */
export async function readRenderedBunnyPlayer(
  topicUrl: string,
  videoId: string,
): Promise<string> {
  const waitMilliseconds = 10000;
  const pollIntervalMilliseconds = 200;
  const topic = new URL(topicUrl);

  if (topic.origin !== location.origin) {
    return "";
  }

  const frame = document.createElement("iframe");

  frame.hidden = true;
  frame.src = topic.href;
  document.body.append(frame);

  try {
    const deadline = Date.now() + waitMilliseconds;

    while (Date.now() < deadline) {
      const playerUrl = (() => {
        try {
          const candidates =
            frame.contentDocument?.querySelectorAll<HTMLIFrameElement>(
              'iframe[src*="mediadelivery.net/embed/"]',
            );

          const player = Array.from(candidates || [])
            .map((candidate) => new URL(candidate.src))
            .find(
              (candidate) =>
                /^(?:player|iframe)\.mediadelivery\.net$/i.test(
                  candidate.hostname,
                ) &&
                candidate.pathname
                  .toLowerCase()
                  .endsWith(`/${videoId.toLowerCase()}`),
            );

          return player?.href || "";
        } catch {
          // The frame can briefly contain a navigation or sign-in page.
          return "";
        }
      })();

      if (playerUrl) {
        return playerUrl;
      }

      await new Promise((resolve) =>
        setTimeout(resolve, pollIntervalMilliseconds),
      );
    }

    return "";
  } finally {
    frame.remove();
  }
}

export async function resolveApiTrackBunnyPlayer(
  mediaUrl: string,
  topicUrl: string,
  tabId: number,
  frameId?: number,
): Promise<string> {
  const media = safeMediaUrl(mediaUrl);
  const topic = safeMediaUrl(topicUrl);

  if (!media || !topic || !validTabId(tabId) || !isApiTrackPage(topic)) {
    return "";
  }

  const parsed = new URL(media);
  const videoId = BUNNY_VIDEO_ID.exec(parsed.pathname)?.[1];

  if (!/(?:^|\.)b-cdn\.net$/i.test(parsed.hostname) || !videoId) {
    return "";
  }

  try {
    const results =
      frameId === undefined
        ? await chrome.scripting.executeScript({
            target: { tabId },
            func: readRenderedBunnyPlayer,
            args: [topic, videoId],
          })
        : await chrome.scripting.executeScript({
            target: { tabId, frameIds: [frameId] },
            func: readBunnyPlayerInFrame,
            args: [videoId],
          });

    const player: unknown = results[0]?.result;

    return isBunnyPlayerUrl(player) ? (player as string) : "";
  } catch {
    return "";
  }
}
