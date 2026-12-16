import type { TrackOutline } from "../lib/track/track-plan.ts";

const OUTLINE_SETTLE_DELAY_MS = 250;
const OUTLINE_COLLECTION_TIMEOUT_MS = 3800;

export function collectOffscreenOutline(
  requestId: string,
  expandSidebarSections: () => void,
  buildSidebarTrackOutline: () => TrackOutline | null,
): void {
  const state: {
    done: boolean;
    best: TrackOutline | null;
    settleTimer: ReturnType<typeof setTimeout> | null;
  } = { done: false, best: null, settleTimer: null };

  const observer = new MutationObserver(inspect);

  const finish = (): void => {
    if (state.done) {
      return;
    }

    state.done = true;
    clearTimeout(hardTimer);

    if (state.settleTimer !== null) {
      clearTimeout(state.settleTimer);
    }

    observer.disconnect();

    window.parent.postMessage(
      {
        source: "opfs-media-packager",
        type: "offscreen-track-outline",
        requestId,
        pageUrl: location.href,
        outline: state.best,
      },
      location.origin,
    );
  };

  function inspect(): void {
    if (state.done) {
      return;
    }

    expandSidebarSections();
    const outline = buildSidebarTrackOutline();

    if (!outline || outline.topics.length <= (state.best?.topics.length || 0)) {
      return;
    }

    state.best = outline;

    if (state.settleTimer !== null) {
      clearTimeout(state.settleTimer);
    }

    state.settleTimer = setTimeout(finish, OUTLINE_SETTLE_DELAY_MS);
  }

  const hardTimer = setTimeout(finish, OUTLINE_COLLECTION_TIMEOUT_MS);

  observer.observe(document.documentElement || document, {
    childList: true,
    subtree: true,
  });

  inspect();
}
