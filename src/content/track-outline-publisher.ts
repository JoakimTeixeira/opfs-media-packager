
import type { TrackOutline } from "../lib/track/track-plan.ts";

interface OffscreenOutlineState {
  inFlight: {
    readonly outline: Promise<TrackOutline | null>;
    readonly cancel: () => void;
  } | null;
  cachedUrl: string;
  cachedOutline: TrackOutline | null;
  readonly attemptedUrls: Set<string>;
}

interface TrackOutlinePublisherDependencies {
  readonly hiddenFrame: boolean;
  readonly hiddenOutlinePrefix: string;
  readonly offscreenOutlineState: OffscreenOutlineState;
  readonly buildSidebarTrackOutline: () => TrackOutline | null;
  readonly sidebarTopicButtonCount: () => number;
  readonly buildOverviewTrackOutline: () => TrackOutline | null;
  readonly buildSpacePostsDomOutline: () => TrackOutline | null;
  readonly buildTrackOutline: () => TrackOutline | null;
  readonly sendTrackOutline: (outline: TrackOutline) => Promise<unknown>;
}

const offscreenDesktopStyle =
  "position:fixed;width:1440px;height:900px;opacity:0;pointer-events:none;border:0;left:-9999px;top:-9999px;";

const OFFSCREEN_OUTLINE_RESPONSE_TIMEOUT_MS = 4500;
const MINIMUM_VISIBLE_SIDEBAR_TOPIC_COUNT = 3;

function isObjectRecord(
  value: unknown,
): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object");
}

function isTrackOutlinePayload(value: unknown): value is TrackOutline {
  return (
    isObjectRecord(value) &&
    typeof value.title === "string" &&
    Array.isArray(value.topics) &&
    value.topics.length >= 1
  );
}

export function createTrackOutlinePublisher(
  dependencies: TrackOutlinePublisherDependencies,
) {
  const {
    hiddenFrame,
    hiddenOutlinePrefix,
    offscreenOutlineState,
    buildSidebarTrackOutline,
    sidebarTopicButtonCount,
    buildOverviewTrackOutline,
    buildSpacePostsDomOutline,
    buildTrackOutline,
    sendTrackOutline,
  } = dependencies;

  function collectOffscreenDesktopOutline(): Promise<TrackOutline | null> {
    if (hiddenFrame || globalThis.top !== globalThis.self) {
      return Promise.resolve(null);
    }

    if (offscreenOutlineState.cachedUrl === location.href) {
      return Promise.resolve(offscreenOutlineState.cachedOutline);
    }

    if (offscreenOutlineState.inFlight) {
      return offscreenOutlineState.inFlight.outline;
    }

    const targetUrl = location.href;

    offscreenOutlineState.attemptedUrls.add(targetUrl);
    const requestId = crypto.randomUUID();
    const pendingFrame = { cancel: () => {} };

    const pending = new Promise<TrackOutline | null>((resolve) => {
      const frame = document.createElement("iframe");

      frame.name = `${hiddenOutlinePrefix}${requestId}`;
      frame.setAttribute("aria-hidden", "true");
      frame.setAttribute("tabindex", "-1");
      frame.style.cssText = offscreenDesktopStyle;
      frame.src = targetUrl;

      const mountFrame = (): void => {
        (document.body || document.documentElement)?.append(frame);
      };

      const cleanup = (outline: TrackOutline | null): void => {
        clearTimeout(timeout);
        globalThis.removeEventListener("DOMContentLoaded", mountFrame);
        globalThis.removeEventListener("message", onMessage);
        frame.remove();
        offscreenOutlineState.inFlight = null;

        if (location.href === targetUrl && outline) {
          offscreenOutlineState.cachedUrl = targetUrl;
          offscreenOutlineState.cachedOutline = outline;
        }

        resolve(outline);
      };

      const onMessage = (event: MessageEvent<unknown>): void => {
        if (
          event.origin !== location.origin ||
          event.source !== frame.contentWindow
        ) {
          return;
        }

        if (!isObjectRecord(event.data)) {
          return;
        }

        if (
          event.data.source !== "opfs-media-packager" ||
          event.data.type !== "offscreen-track-outline" ||
          event.data.requestId !== requestId ||
          event.data.pageUrl !== targetUrl
        ) {
          return;
        }

        cleanup(
          isTrackOutlinePayload(event.data.outline) ? event.data.outline : null,
        );
      };

      pendingFrame.cancel = () => cleanup(null);

      const timeout = setTimeout(
        pendingFrame.cancel,
        OFFSCREEN_OUTLINE_RESPONSE_TIMEOUT_MS,
      );

      globalThis.addEventListener("message", onMessage);

      if (document.body) {
        mountFrame();
      }

      if (!document.body) {
        globalThis.addEventListener("DOMContentLoaded", mountFrame, {
          once: true,
        });
      }
    });

    offscreenOutlineState.inFlight = {
      outline: pending,
      cancel: pendingFrame.cancel,
    };

    return pending;
  }

  function publishTrackOutline(
    outline: TrackOutline,
    force: boolean,
    state: { lastOutlineFingerprint: string },
  ): Promise<unknown> | undefined {
    const fingerprint = JSON.stringify(outline);

    if (!force && fingerprint === state.lastOutlineFingerprint) {
      return;
    }

    state.lastOutlineFingerprint = fingerprint;

    return sendTrackOutline(outline).catch(() => undefined);
  }

  function reportSidebarTrackOutline(
    force: boolean,
    state: { lastOutlineFingerprint: string },
  ): Promise<unknown> | undefined {
    if (
      !/^\/c\/[^/]+\/sections\/[^/]+\/lessons\/[^/]+/i.test(location.pathname)
    ) {
      return undefined;
    }

    const visibleOutline = buildSidebarTrackOutline();

    const hasMountedSidebar =
      Boolean(document.querySelector("aside, [role=complementary]")) &&
      sidebarTopicButtonCount() > 0;

    if (
      visibleOutline &&
      (hasMountedSidebar ||
        visibleOutline.topics.length >= MINIMUM_VISIBLE_SIDEBAR_TOPIC_COUNT)
    ) {
      return publishTrackOutline(visibleOutline, force, state);
    }

    if (
      !force &&
      (window.innerWidth >= 1024 ||
        offscreenOutlineState.attemptedUrls.has(location.href))
    ) {
      return visibleOutline
        ? publishTrackOutline(visibleOutline, force, state)
        : undefined;
    }

    const pageUrl = location.href;

    return collectOffscreenDesktopOutline().then((desktopOutline) => {
      if (location.href !== pageUrl) {
        return undefined;
      }

      const chosen =
        desktopOutline &&
        desktopOutline.topics.length >= (visibleOutline?.topics.length || 0)
          ? desktopOutline
          : visibleOutline;

      if (!chosen) {
        return undefined;
      }

      return publishTrackOutline(chosen, force, state);
    });
  }

  function reportOverviewTrackOutline(
    force: boolean,
    state: { lastOutlineFingerprint: string },
  ): Promise<unknown> | undefined {
    const outline = buildOverviewTrackOutline() || buildSpacePostsDomOutline();

    return outline ? publishTrackOutline(outline, force, state) : undefined;
  }

  function reportTrackOutline(
    force: boolean,
    state: { lastOutlineFingerprint: string },
  ): Promise<unknown> | undefined {
    if (hiddenFrame) {
      return undefined;
    }

    if (
      /^\/c\/[^/]+\/sections\/[^/]+\/lessons\/[^/]+/i.test(location.pathname)
    ) {
      return reportSidebarTrackOutline(force, state);
    }

    if (/^\/c\/[^/]+\/?$/i.test(location.pathname)) {
      if (force) {
        window.postMessage(
          {
            source: "opfs-media-packager",
            type: "collect-space-posts-outline",
          },
          location.origin,
        );
      }

      return reportOverviewTrackOutline(force, state);
    }

    const outline = buildTrackOutline();

    return outline ? publishTrackOutline(outline, force, state) : undefined;
  }

  return Object.freeze({
    isTrackOutlinePayload,
    publishTrackOutline,
    reportSidebarTrackOutline,
    reportOverviewTrackOutline,
    reportTrackOutline,
  });
}
