import {
  isSidebarTopicElement,
  sidebarTopicButtons,
} from "./sidebar-topic-candidates.ts";
import {
  SECTION_COUNT_PATTERN,
  TOPIC_BADGE_PATTERN,
  ancestorChainWithin,
  cleanText,
  elementTextLines,
  sidebarSectionTitle,
  topicTitle,
} from "./topic-outline-dom.ts";
import { normalizeTopicTitleKey } from "../lib/track/track-plan.ts";
import type { SidebarClickResult } from "./types.ts";

interface SidebarNavigationDependencies {
  readonly resetSubtitleTrackingForNavigation: () => void;
  readonly expandSidebarSections: () => boolean;
}

export function createSidebarNavigationService(
  dependencies: SidebarNavigationDependencies,
) {
  const { resetSubtitleTrackingForNavigation, expandSidebarSections } =
    dependencies;

  function normalizeTopicKey(value: string): string {
    return normalizeTopicTitleKey(cleanText(value));
  }

  const SIDEBAR_TRUNCATED_MIN_KEY_LENGTH = 12;

  function matchesTruncatedSidebarTitle(
    candidateKey: string,
    normalizedTarget: string,
  ): boolean {
    if (
      candidateKey.length < SIDEBAR_TRUNCATED_MIN_KEY_LENGTH ||
      normalizedTarget.length < SIDEBAR_TRUNCATED_MIN_KEY_LENGTH
    ) {
      return false;
    }

    return (
      normalizedTarget.includes(candidateKey) ||
      candidateKey.includes(normalizedTarget)
    );
  }

  function sectionFilteredMatches(
    matches: readonly Element[],
    normalizedSection: string,
  ): readonly Element[] {
    if (matches.length <= 1 || !normalizedSection) {
      return matches;
    }

    const inSection = matches.filter(
      (element) =>
        normalizeTopicKey(sidebarSectionTitle(element)) === normalizedSection,
    );

    return inSection.length ? inSection : matches;
  }

  function isActiveRowMatchingTarget(
    activeRow: Element | null,
    buttons: readonly Element[],
    normalizedTarget: string,
    normalizedSection: string,
  ): boolean {
    if (!activeRow) {
      return false;
    }

    const activeKey = normalizeTopicKey(topicTitle(activeRow));
    const exactActiveMatch = activeKey === normalizedTarget;

    const exactButtons = buttons.filter(
      (button) => normalizeTopicKey(topicTitle(button)) === normalizedTarget,
    );

    const truncatedActiveMatch =
      !exactActiveMatch &&
      exactButtons.length === 0 &&
      matchesTruncatedSidebarTitle(activeKey, normalizedTarget);

    if (!exactActiveMatch && !truncatedActiveMatch) {
      return false;
    }

    if (!normalizedSection) {
      return true;
    }

    const hasSidebarCandidate =
      exactButtons.length > 0 ||
      (truncatedActiveMatch &&
        buttons.some((button) =>
          matchesTruncatedSidebarTitle(
            normalizeTopicKey(topicTitle(button)),
            normalizedTarget,
          ),
        ));

    if (!hasSidebarCandidate) {
      return true;
    }

    return (
      normalizeTopicKey(sidebarSectionTitle(activeRow)) === normalizedSection
    );
  }

  function matchingSidebarButton(
    buttons: readonly Element[],
    normalizedTarget: string,
    normalizedSection: string,
  ): Element | null {
    const exactMatches = buttons.filter(
      (button) => normalizeTopicKey(topicTitle(button)) === normalizedTarget,
    );

    if (exactMatches.length > 0) {
      return sectionFilteredMatches(exactMatches, normalizedSection)[0] ?? null;
    }

    const truncatedMatches = buttons.filter((button) =>
      matchesTruncatedSidebarTitle(
        normalizeTopicKey(topicTitle(button)),
        normalizedTarget,
      ),
    );

    const disambiguated = sectionFilteredMatches(
      truncatedMatches,
      normalizedSection,
    );

    return disambiguated.length === 1 ? disambiguated[0] : null;
  }

  /**
   * Waits briefly for a sidebar-only track player to finish rendering, expands
   * any collapsed sections, then clicks the requested sidebar topic button
   * (preferring an exact title + section match so reused worker frames stay
   * accurate even when the active row moves, duplicate titles exist across
   * sections, or sections hydrate asynchronously).
   */
  function clickSidebarTopic(
    topicIndex: number | undefined,
    targetTitle = "",
    targetSection = "",
  ): Promise<SidebarClickResult> {
    const normalizedTarget = targetTitle ? normalizeTopicKey(targetTitle) : "";

    const normalizedSection = targetSection
      ? normalizeTopicKey(targetSection)
      : "";

    const clickButton = (button: HTMLElement): SidebarClickResult => {
      resetSubtitleTrackingForNavigation();
      button.click();

      return { ok: true };
    };

    const tryClick = (
      allowIndexFallback = false,
    ): SidebarClickResult | null => {
      const expanded = expandSidebarSections();
      const buttons = sidebarTopicButtons();

      if (!buttons.length) {
        return null;
      }

      if (normalizedTarget) {
        const sidebar = buttons[0].closest("aside, [role=complementary]");

        const activeRow = sidebar
          ? findActiveSidebarTopic(sidebar, buttons)
          : null;

        if (
          isActiveRowMatchingTarget(
            activeRow,
            buttons,
            normalizedTarget,
            normalizedSection,
          )
        ) {
          return { ok: true, alreadyActive: true };
        }

        const byTitle = matchingSidebarButton(
          buttons,
          normalizedTarget,
          normalizedSection,
        );

        if (byTitle instanceof HTMLElement) {
          return clickButton(byTitle);
        }

        if (expanded || !allowIndexFallback) {
          return null;
        }
      }

      const button =
        typeof topicIndex === "number" && Number.isInteger(topicIndex)
          ? buttons[topicIndex]
          : null;

      return button instanceof HTMLElement ? clickButton(button) : null;
    };

    const immediate = tryClick(false);

    if (immediate) {
      return Promise.resolve(immediate);
    }

    return new Promise<SidebarClickResult>((resolve) => {
      const finish = (result: SidebarClickResult | null): void => {
        clearTimeout(timeout);
        observer.disconnect();
        resolve(result || { ok: false });
      };

      const observer = new MutationObserver(() => {
        const result = tryClick(false);

        if (result) {
          finish(result);
        }
      });

      const timeout = setTimeout(() => finish(tryClick(true)), 5000);

      observer.observe(document.documentElement || document, {
        childList: true,
        subtree: true,
      });
    });
  }

  function activeRowFromBadge(
    candidate: Element,
    sidebar: Element,
    buttonSet: ReadonlySet<Element>,
  ): Element | null {
    const validAncestors: Element[] = [];

    for (const current of ancestorChainWithin(candidate, sidebar)) {
      if (
        buttonSet.has(current) ||
        current.querySelector("button") ||
        elementTextLines(current).some((line) =>
          SECTION_COUNT_PATTERN.test(line),
        )
      ) {
        break;
      }

      const badgeCount = elementTextLines(current).filter((line) =>
        TOPIC_BADGE_PATTERN.test(line),
      ).length;

      if (badgeCount > 1) {
        break;
      }

      if (isSidebarTopicElement(current)) {
        validAncestors.push(current);
      }
    }

    return validAncestors.at(-1) || null;
  }

  /**
   * Finds the active (currently open) item row when the player renders it as a
   * non-button container alongside the sidebar item buttons.
   */
  function findActiveSidebarTopic(
    sidebar: Element,
    buttons: readonly Element[],
  ): Element | null {
    const buttonSet = new Set(buttons);

    const byBadge =
      [...sidebar.querySelectorAll("span, div, p")]
        .filter((candidate) => !candidate.closest("button"))
        .filter((candidate) =>
          TOPIC_BADGE_PATTERN.test(
            cleanText(elementTextLines(candidate).join(" ")),
          ),
        )
        .map((candidate) => activeRowFromBadge(candidate, sidebar, buttonSet))
        .find((row): row is Element => row !== null) || null;

    if (byBadge) {
      return byBadge;
    }

    // Fallback for custom track nouns (e.g., "Mentoria", "Desafio") when the
    // active row is a non-button thumbnail card rendered beside topic buttons.
    const buttonParents = new Set(
      buttons
        .map((button) => button.parentElement)
        .filter((parent): parent is HTMLElement => parent !== null),
    );

    for (const parent of buttonParents) {
      const siblingRow = [...parent.children].find(
        (child) =>
          !buttonSet.has(child) &&
          !child.querySelector("button") &&
          isSidebarTopicElement(child),
      );

      if (siblingRow) {
        return siblingRow;
      }
    }

    return null;
  }

  /**
   * Converts sidebar controls into a navigable topic list in exact sidebar DOM
   * order. The player changes topics through button clicks and does not expose
   * a distinct topic URL.
   */

  return Object.freeze({
    clickSidebarTopic,
    findActiveSidebarTopic,
    normalizeTopicKey,
  });
}
