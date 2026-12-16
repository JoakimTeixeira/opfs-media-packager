import {
  trackRootFolderName,
  type TrackOutline,
  type UsableTrackTopic as TrackOutlineTopic,
} from "../lib/track/track-plan.ts";
import type { SidebarTopicEntry } from "./types.ts";
import {
  TOPIC_BADGE_PATTERN,
  TOPIC_BADGE_SUFFIX_PATTERN,
  ancestorChainWithin,
  cleanText,
  elementTextLines,
  isSectionHeadingText,
  sidebarSectionTitle,
  topicTitle,
  tryParseUrl,
} from "./topic-outline-dom.ts";

interface OverviewOutlineDependencies {
  readonly assembleTrackOutline: (
    title: string,
    topics: readonly SidebarTopicEntry[],
  ) => TrackOutline;
  readonly firstNonEmptyHeading: (
    root: ParentNode,
    selectors: readonly string[],
  ) => string;
  readonly sidebarTrackTitle: () => string;
}

function overviewSectionTitle(
  anchor: Element,
  overviewRoot: Element | null,
): string {
  for (const ancestor of ancestorChainWithin(anchor, overviewRoot)) {
    const header = ancestor.querySelector(
      ":scope > h3, :scope > button, :scope > [role=button], :scope > [class*=header]",
    );

    const candidate = header || ancestor.previousElementSibling;

    if (!candidate) {
      continue;
    }

    const headingLine = elementTextLines(candidate).find(
      (line) =>
        isSectionHeadingText(line) &&
        !/^\d+$/.test(line) &&
        !TOPIC_BADGE_PATTERN.test(line) &&
        !TOPIC_BADGE_SUFFIX_PATTERN.test(line),
    );

    if (headingLine) {
      return headingLine;
    }
  }

  return sidebarSectionTitle(anchor);
}

function spaceSlugFromPath(pathname: string): string {
  return /^\/c\/([^/]+)\/?$/i.exec(pathname)?.[1]?.toLowerCase() || "";
}

function spacePostItemTitle(anchor: Element): string {
  const headingText = cleanText(
    anchor.querySelector("h1, h2, h3")?.textContent || "",
  );

  const rawText =
    headingText || cleanText(elementTextLines(anchor).join(" ")) || "";

  const stripped = rawText.replace(/^\d{1,2}:\d{2}\s+/, "").trim();

  return stripped || rawText;
}

interface SpacePostAnchor {
  readonly id: string;
  readonly url: string;
  readonly title: string;
}

function collectSpacePostAnchors(
  root: Element,
  current: URL,
  currentSlug: string,
): {
  readonly slugCounts: Map<string, number>;
  readonly bestAnchors: Map<string, SpacePostAnchor>;
} {
  const postLinkPattern = /^\/c\/([^/]+)\/(?!sections\/?$)([^/?#]+)\/?$/i;
  const slugCounts = new Map<string, number>();
  const bestAnchors = new Map<string, SpacePostAnchor>();

  for (const anchor of root.querySelectorAll("a[href]")) {
    if (anchor.closest("header, nav, aside, footer, [role=complementary]")) {
      continue;
    }

    const url = tryParseUrl(anchor.getAttribute("href") || "", current);

    if (url?.origin !== current.origin) {
      continue;
    }

    const match = postLinkPattern.exec(url.pathname);

    if (match?.[1].toLowerCase() !== currentSlug) {
      continue;
    }

    const slugKey = decodeURIComponent(match[2]).toLowerCase();

    slugCounts.set(slugKey, (slugCounts.get(slugKey) || 0) + 1);
    const outlineTopicTitle = spacePostItemTitle(anchor);
    const existing = bestAnchors.get(slugKey);

    if (!existing || outlineTopicTitle.length > existing.title.length) {
      bestAnchors.set(slugKey, {
        id: match[2],
        url: new URL(url.pathname, current.origin).href,
        title: outlineTopicTitle,
      });
    }
  }

  return { slugCounts, bestAnchors };
}

export function createOverviewOutlineService(
  dependencies: OverviewOutlineDependencies,
) {
  const { assembleTrackOutline, firstNonEmptyHeading, sidebarTrackTitle } =
    dependencies;

  const topicIdentifierCaptureIndex = 3;

  function overviewTrackTitle(): string {
    const cleaned = firstNonEmptyHeading(document, [
      "main h1, [role=main] h1",
      "h1",
    ]);

    if (cleaned && isSectionHeadingText(cleaned)) {
      return cleaned;
    }

    return sidebarTrackTitle();
  }

  function buildOverviewTrackOutline(): TrackOutline | null {
    const currentSlug = spaceSlugFromPath(location.pathname);

    if (!currentSlug) {
      return null;
    }

    const current = new URL(location.href);

    const overviewRoot =
      document.querySelector("main, [role=main]") || document;

    const byTopic = new Map<string, SidebarTopicEntry>();

    const topicLinkPattern =
      /^\/c\/([^/]+)\/sections\/([^/?#]+)\/lessons\/([^/?#]+)/i;

    for (const anchor of overviewRoot.querySelectorAll("a[href]")) {
      const url = tryParseUrl(anchor.getAttribute("href") || "", current);

      if (!url) {
        continue;
      }

      const match = topicLinkPattern.exec(url.pathname);

      if (
        match?.[1].toLowerCase() !== currentSlug ||
        byTopic.has(match[topicIdentifierCaptureIndex])
      ) {
        continue;
      }

      const title = topicTitle(anchor);

      const heading = overviewSectionTitle(
        anchor,
        overviewRoot instanceof Element ? overviewRoot : null,
      );

      byTopic.set(
        match[topicIdentifierCaptureIndex],
        Object.freeze({
          id: match[topicIdentifierCaptureIndex],
          url: url.href,
          title,
          sectionKey: match[2],
          sectionTitle: heading && heading !== title ? heading : "",
        }),
      );
    }

    if (byTopic.size < 1) {
      return null;
    }

    return assembleTrackOutline(overviewTrackTitle(), [...byTopic.values()]);
  }

  function buildSpacePostsDomOutline(): TrackOutline | null {
    const currentSlug = spaceSlugFromPath(location.pathname);

    if (!currentSlug) {
      return null;
    }

    const current = new URL(location.href);
    const root = document.querySelector("main, [role=main]") || document.body;

    if (!root) {
      return null;
    }

    const isPastEventsView =
      new URLSearchParams(location.search).get("pastEvents") === "true" ||
      Boolean(root.querySelector('a[href*="pastEvents="]'));

    const { slugCounts, bestAnchors } = collectSpacePostAnchors(
      root,
      current,
      currentSlug,
    );

    const isCardLayout = [...slugCounts.values()].some((count) => count >= 2);

    if ((!isPastEventsView && !isCardLayout) || bestAnchors.size < 1) {
      return null;
    }

    const title = overviewTrackTitle();
    const rootFolder = trackRootFolderName(title, location.href);

    const topics: TrackOutlineTopic[] = [...bestAnchors.values()].map(
      (entry, index) => ({
        id: entry.id,
        url: entry.url,
        fileTitle: `${index + 1}. ${entry.title || cleanText(entry.id.replaceAll("-", " "))}`,
        folderPath: [rootFolder],
      }),
    );

    return { title, topics };
  }

  return Object.freeze({
    buildOverviewTrackOutline,
    buildSpacePostsDomOutline,
  });
}
