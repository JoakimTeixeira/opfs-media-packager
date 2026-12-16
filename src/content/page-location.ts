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
  readonly sendPageLocation: (pageUrl: string) => void;
}

const TOP_LEVEL_NAVIGATION_REPORT_DELAY_MS = 250;

export function createPageLocationReporter(
  dependencies: PageLocationDependencies,
) {
  function resetSubtitleTrackingForNavigation(): void {
    dependencies.sentTracks.clear();
    dependencies.sentEmbedUrls.clear();

    dependencies.state.resourceScanFloor =
      typeof performance?.getEntriesByType === "function"
        ? performance.getEntriesByType("resource").length
        : 0;
  }

  function reportPageLocation(): void {
    if (dependencies.hiddenHelperFrame) {
      return;
    }

    if (dependencies.state.lastReportedPageUrl === location.href) {
      return;
    }

    const hasNavigated = Boolean(dependencies.state.lastReportedPageUrl);

    if (hasNavigated) {
      resetSubtitleTrackingForNavigation();
    }

    dependencies.state.lastReportedPageUrl = location.href;
    dependencies.state.lastOutlineFingerprint = "";
    dependencies.offscreenOutlineState.inFlight?.cancel();
    dependencies.offscreenOutlineState.cachedUrl = "";
    dependencies.offscreenOutlineState.cachedOutline = null;
    dependencies.sendPageLocation(location.href);

    if (hasNavigated && globalThis.top === globalThis.self) {
      setTimeout(
        () => dependencies.reportTrackOutline(true),
        TOP_LEVEL_NAVIGATION_REPORT_DELAY_MS,
      );
    }
  }

  return Object.freeze({
    reportPageLocation,
    resetSubtitleTrackingForNavigation,
  });
}
