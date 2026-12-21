import type { TrackOutline } from "../lib/track/track-plan.ts";

interface PageLocationState {
  lastReportedPageUrl: string;
  lastOutlineFingerprint: string;
  resourceScanFloor: number;
}

interface OffscreenOutlineState {
  inFlight: { readonly cancel: () => void } | null;
  cachedUrl: string;
  cachedOutline: TrackOutline | null;
}

interface PageLocationDependencies {
  readonly hiddenHelperFrame: boolean;
  readonly state: PageLocationState;
  readonly sentTracks: Set<string>;
  readonly sentEmbedUrls: Set<string>;
  readonly offscreenOutlineState: OffscreenOutlineState;
  readonly reportTrackOutline: (force: boolean) => void;
  readonly onNavigationSettled?: () => void;
  readonly sendPageLocation: (pageUrl: string) => void;
}

const TOP_LEVEL_NAVIGATION_REPORT_DELAY_MS = 250;

export function createPageLocationReporter(
  dependencies: PageLocationDependencies,
) {
  const timers: { settled: ReturnType<typeof setTimeout> | null } = {
    settled: null,
  };

  function resetSubtitleTrackingForNavigation(): void {
    dependencies.sentTracks.clear();
    dependencies.sentEmbedUrls.clear();

    dependencies.state.resourceScanFloor =
      typeof performance?.getEntriesByType === "function"
        ? performance.getEntriesByType("resource").length
        : 0;
  }

  function scheduleNavigationSettled(navigatedUrl: string): void {
    if (timers.settled !== null) {
      clearTimeout(timers.settled);
    }

    timers.settled = setTimeout(() => {
      timers.settled = null;

      if (location.href !== navigatedUrl) {
        return;
      }

      if (dependencies.onNavigationSettled) {
        dependencies.onNavigationSettled();

        return;
      }

      dependencies.reportTrackOutline(true);
    }, TOP_LEVEL_NAVIGATION_REPORT_DELAY_MS);
  }

  function reportPageLocation(force = false): boolean {
    if (dependencies.hiddenHelperFrame) {
      return false;
    }

    if (!force && dependencies.state.lastReportedPageUrl === location.href) {
      return false;
    }

    const hasNavigated = Boolean(dependencies.state.lastReportedPageUrl);

    if (hasNavigated || force) {
      resetSubtitleTrackingForNavigation();
    }

    const navigatedUrl = location.href;

    dependencies.state.lastReportedPageUrl = navigatedUrl;
    dependencies.state.lastOutlineFingerprint = "";
    dependencies.offscreenOutlineState.inFlight?.cancel();
    dependencies.offscreenOutlineState.cachedUrl = "";
    dependencies.offscreenOutlineState.cachedOutline = null;
    dependencies.sendPageLocation(navigatedUrl);

    if ((hasNavigated || force) && globalThis.top === globalThis.self) {
      scheduleNavigationSettled(navigatedUrl);
    }

    return hasNavigated || force;
  }

  return Object.freeze({
    reportPageLocation,
    resetSubtitleTrackingForNavigation,
  });
}
