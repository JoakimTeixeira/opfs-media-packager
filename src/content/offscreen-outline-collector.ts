import type { TrackOutline } from "../lib/track/track-plan.ts";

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

    state.settleTimer = setTimeout(finish, 250);
  }

  const hardTimer = setTimeout(finish, 3800);

  observer.observe(document.documentElement || document, {
    childList: true,
    subtree: true,
  });

  inspect();
}
