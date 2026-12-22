import { tryParseUrl } from "./topic-outline-dom.ts";

const hiddenFrameStyle =
  "position:fixed;width:1440px;height:900px;opacity:0;pointer-events:none;border:0;left:-9999px;top:-9999px;";

export function createHiddenProbeFrameService(
  frames: Map<string, HTMLIFrameElement>,
  framePrefix: string,
) {
  function close(probeId: string): void {
    const frame = frames.get(probeId);

    if (!frame) {
      return;
    }

    frames.delete(probeId);
    frame.remove();
  }

  function open(probeId: string, url: string): boolean {
    close(probeId);
    const parsed = tryParseUrl(url);

    if (parsed?.origin !== location.origin) {
      return false;
    }

    const frame = document.createElement("iframe");

    frame.setAttribute(
      "sandbox",
      "allow-scripts allow-same-origin allow-forms",
    );

    frame.name = `${framePrefix}${probeId}`;
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("tabindex", "-1");
    frame.style.cssText = hiddenFrameStyle;
    frame.src = parsed.href;
    (document.body || document.documentElement).append(frame);
    frames.set(probeId, frame);

    return true;
  }

  function navigate(probeId: string, url: string): boolean {
    const frame = frames.get(probeId);
    const parsed = tryParseUrl(url);

    if (!frame || parsed?.origin !== location.origin) {
      return false;
    }

    frame.src = parsed.href;

    return true;
  }

  return Object.freeze({ open, navigate, close });
}
