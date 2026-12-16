import {
  trackRootFolderName,
  type UsableTrackTopic as TrackOutlineTopic,
  type TrackOutline,
} from "../lib/track/track-plan.ts";
import type {
  ButtonSidebarTopic,
  SidebarSectionAccumulator,
  SidebarTopicEntry,
} from "./types.ts";
import {
  cleanText,
  isSectionHeadingText,
  serializedSidebarTopicUrls,
  sidebarSectionTitle,
  topicTitle,
  tryParseUrl,
} from "./topic-outline-dom.ts";
import { dataAttributeValue } from "../lib/shared/dom.ts";

interface SidebarOutlineDependencies {
  readonly buttonSidebarTopics: (current: URL) => ButtonSidebarTopic[];
}

function assembleTrackOutline(
  trackTitle: string,
  found: readonly SidebarTopicEntry[],
): TrackOutline {
  const sections = new Map<string, SidebarSectionAccumulator>();

  for (const item of found) {
    const existing = sections.get(item.sectionKey);

    const section = existing || {
      number: sections.size + 1,
      title: `Section ${sections.size + 1}`,
      titled: false,
      count: 0,
    };

    if (!existing) {
      sections.set(item.sectionKey, section);
    }

    if (!section.titled && item.sectionTitle) {
      section.title = item.sectionTitle;
      section.titled = true;
    }
  }

  const topics = found.flatMap((item): TrackOutlineTopic[] => {
    const section = sections.get(item.sectionKey);

    if (!section) {
      return [];
    }

    section.count += 1;

    return [
      {
        id: item.id,
        url: item.url,
        fileTitle: `${section.number}.${section.count} ${item.title}`,
        folderPath: [
          trackRootFolderName(trackTitle, location.href),
          `${section.number}. ${section.title}`,
        ],
        ...(typeof item.navigationIndex === "number" &&
        Number.isInteger(item.navigationIndex)
          ? { navigationIndex: item.navigationIndex }
          : {}),
      },
    ];
  });

  return { title: trackTitle, topics };
}

export function createSidebarOutlineService(
  dependencies: SidebarOutlineDependencies,
) {
  const { buttonSidebarTopics } = dependencies;
  const topicPath = /\/sections\/([^/?#]+)\/lessons\/([^/?#]+)/i;

  function sidebarTrackTitle(): string {
    const header = document.querySelector("header, [role=banner]");

    if (header) {
      const copy = header.cloneNode(true);

      if (copy instanceof Element) {
        for (const element of copy.querySelectorAll(
          "button, [role=button], svg, script, style",
        )) {
          element.remove();
        }

        const line = (copy.textContent || "")
          .split(/\r?\n/)
          .map(cleanText)
          .find(isSectionHeadingText);

        if (line) {
          return line;
        }
      }
    }

    const fromTitle = cleanText(document.title.split(/[|·–-]/).at(-1) || "");

    if (fromTitle) {
      return fromTitle;
    }

    const slug = /^\/c\/([^/]+)/i.exec(location.pathname)?.[1] || "Track";

    return cleanText(decodeURIComponent(slug).replaceAll("-", " "));
  }

  /**
   * Finds the topic links of a sidebar-only track player. Topics are found
   * from their links, grouped by the section id in each link, and listed once in
   * page order. Sidebar links are preferred so that "next topic" links elsewhere
   * on the page cannot change the order.
   */
  function sidebarTopicLinks(
    current: URL,
    sidebarOnly = false,
  ): SidebarTopicEntry[] {
    const byTopic = new Map<string, SidebarTopicEntry>();

    const add = (href: string, element: Element | null): void => {
      const url = tryParseUrl(href, current);

      if (!url) {
        return;
      }

      const match = topicPath.exec(url.pathname);

      if (!match || byTopic.has(match[2])) {
        return;
      }

      const title = element ? topicTitle(element) : "Topic";
      const heading = element ? sidebarSectionTitle(element) : "";

      byTopic.set(
        match[2],
        Object.freeze({
          id: match[2],
          url: url.href,
          title,
          sectionKey: match[1],
          sectionTitle: heading && heading !== title ? heading : "",
        }),
      );
    };

    const addLinks = (selector: string): void => {
      for (const candidate of document.querySelectorAll(selector)) {
        const href =
          candidate.getAttribute("href") ||
          dataAttributeValue(candidate, "href");

        if (href) {
          add(href, candidate);
        }
      }
    };

    addLinks(
      "aside a[href], [role=complementary] a[href], nav a[href], aside [data-href]",
    );

    if (sidebarOnly) {
      return [...byTopic.values()];
    }

    if (byTopic.size < 2) {
      addLinks("a[href], [data-href]");
    }

    if (byTopic.size < 2) {
      for (const href of serializedSidebarTopicUrls(current)) {
        add(href, null);
      }
    }

    return [...byTopic.values()];
  }

  /** Opens collapsed sidebar sections once so that all of their topics render. */
  const expandedSidebarControls = new WeakSet<Element>();

  function isExpandableSidebarControl(
    control: Element,
    label: string,
  ): boolean {
    if (
      expandedSidebarControls.has(control) ||
      control.hasAttribute("aria-haspopup") ||
      control.closest("header")
    ) {
      return false;
    }

    if (
      !label ||
      /^(?:fechar|abrir|barra|sidebar|menu|close|toggle|mostrar)\b/i.test(
        label,
      )
    ) {
      return false;
    }

    return true;
  }

  function expandSidebarSections(): boolean {
    const controls = [
      ...document.querySelectorAll(
        'aside [aria-expanded="false"], [role=complementary] [aria-expanded="false"]',
      ),
    ].filter((control) => {
      const label = cleanText(
        control.getAttribute("aria-label") || control.textContent || "",
      );

      return isExpandableSidebarControl(control, label);
    });

    for (const control of controls) {
      expandedSidebarControls.add(control);

      if (control instanceof HTMLElement) {
        control.click();
      }
    }

    return controls.length > 0;
  }

  function resolvedSidebarTopics(current: URL): SidebarTopicEntry[] {
    const buttons = buttonSidebarTopics(current).map((item) =>
      Object.freeze({
        ...item,
        sectionKey: item.section,
        sectionTitle: item.section,
      }),
    );

    const links = sidebarTopicLinks(current, buttons.length >= 2);

    return buttons.length > links.length ? buttons : links;
  }

  function buildSidebarTrackOutline(): TrackOutline | null {
    if (
      !/^\/c\/[^/]+\/sections\/[^/]+\/lessons\/[^/]+/i.test(location.pathname)
    ) {
      return null;
    }

    const current = new URL(location.href);
    const trackTitle = sidebarTrackTitle();
    const found = resolvedSidebarTopics(current);

    if (found.length < 2) {
      return null;
    }

    return assembleTrackOutline(trackTitle, found);
  }

  return Object.freeze({
    assembleTrackOutline,
    buildSidebarTrackOutline,
    expandSidebarSections,
    sidebarTrackTitle,
  });
}
