type FrameReadyMessage =
  | { type: "hidden-probe-frame-ready"; probeId: string }
  | { type: "diagram-frame-ready" | "slides-frame-ready"; token: string };

const ignoreFrameReadyErrors = () => chrome.runtime.lastError;

export function sendFrameReadyMessage(message: FrameReadyMessage): void {
  chrome.runtime.sendMessage(message, ignoreFrameReadyErrors);
}
