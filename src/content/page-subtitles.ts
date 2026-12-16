import {
  isSubtitleResourceUrl,
  isStoryboardSubtitleUrl,
} from "../lib/subtitles/subtitle-tracks.ts";
import type { PageSubtitleTrack } from "./types.ts";
import { tryParseUrl } from "./topic-outline-dom.ts";

interface SubtitleTrackMessage {
  readonly type: "page-subtitle-tracks";
  readonly tracks: readonly PageSubtitleTrack[];
  readonly pageUrl: string;
}

interface PageSubtitleDependencies {
  readonly resourceScanFloor: () => number;
  readonly sentTracks: Set<string>;
  readonly hiddenOutlineId: () => string;
  readonly pageUrl: () => string;
  readonly sendMessage: (message: SubtitleTrackMessage) => Promise<void>;
}

function isHttpUrl(parsed: URL | null): parsed is URL {
  return (
    parsed !== null &&
    (parsed.protocol === "https:" || parsed.protocol === "http:")
  );
}

export function createPageSubtitleService(
  dependencies: PageSubtitleDependencies,
) {
  const {
    resourceScanFloor,
    sentTracks,
    hiddenOutlineId,
    pageUrl,
    sendMessage,
  } = dependencies;

  const SUBTITLE_TRACK_SELECTOR =
    'track[kind="subtitles"], track[kind="captions"], track[src$=".vtt"], track[src*=".vtt?"]';

  function collectDomTrackElements(): HTMLTrackElement[] {
    const roots: ParentNode[] = [document];

    for (const host of document.querySelectorAll(
      "hls-video, mux-video, video-js, media-controller, [data-player]",
    )) {
      if (host.shadowRoot) {
        roots.push(host.shadowRoot);
      }
    }

    return roots.flatMap((root) => [
      ...root.querySelectorAll<HTMLTrackElement>(SUBTITLE_TRACK_SELECTOR),
    ]);
  }

  function collectPerformanceSubtitleTracks(
    seen: Set<string>,
  ): PageSubtitleTrack[] {
    if (typeof performance?.getEntriesByType !== "function") {
      return [];
    }

    const entries = performance
      .getEntriesByType("resource")
      .slice(resourceScanFloor())
      .reverse();

    return entries
      .map((entry): PageSubtitleTrack | null => {
        const parsed = tryParseUrl(entry.name || "");

        if (
          !isHttpUrl(parsed) ||
          !isSubtitleResourceUrl(parsed.href) ||
          seen.has(parsed.href)
        ) {
          return null;
        }

        seen.add(parsed.href);

        return Object.freeze({
          url: parsed.href,
          language: "Subtitle",
          label: "",
        });
      })
      .filter((track): track is PageSubtitleTrack => track !== null);
  }

  /** Collects all subtitle/caption tracks currently declared in the DOM or fetched by the page. */
  function collectPageSubtitleTracks(): PageSubtitleTrack[] {
    const seen = new Set<string>();

    const domTracks = collectDomTrackElements()
      .map((element): PageSubtitleTrack | null => {
        if ((element.getAttribute("kind") || "").toLowerCase() === "metadata") {
          return null;
        }

        const parsed = tryParseUrl(
          element.getAttribute("src") || "",
          document.baseURI,
        );

        if (
          !isHttpUrl(parsed) ||
          isStoryboardSubtitleUrl(parsed.href) ||
          seen.has(parsed.href)
        ) {
          return null;
        }

        seen.add(parsed.href);

        const language =
          element.getAttribute("srclang") ||
          element.getAttribute("lang") ||
          element.label ||
          "Subtitle";

        return Object.freeze({
          url: parsed.href,
          language,
          label: element.label || language,
        });
      })
      .filter((track): track is PageSubtitleTrack => track !== null);

    return [...domTracks, ...collectPerformanceSubtitleTracks(seen)];
  }

  /** Reports newly declared subtitle tracks to the extension. */
  function reportTracks(force = false): void {
    if (hiddenOutlineId()) {
      return;
    }

    const tracks: PageSubtitleTrack[] = [];

    for (const track of collectPageSubtitleTracks()) {
      if (!force && sentTracks.has(track.url)) {
        continue;
      }

      sentTracks.add(track.url);
      tracks.push(track);
    }

    if (tracks.length) {
      sendMessage({
        type: "page-subtitle-tracks",
        tracks,
        pageUrl: pageUrl(),
      }).catch(() => {});
    }
  }

  return Object.freeze({ collectPageSubtitleTracks, reportTracks });
}
