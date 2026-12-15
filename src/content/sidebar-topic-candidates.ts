import {
  ACTION_BUTTON_PATTERN,
  SECTION_COUNT_PATTERN,
  TOPIC_BADGE_PATTERN,
  TOPIC_BADGE_SUFFIX_PATTERN,
  cleanText,
  elementTextLines,
} from "./topic-outline-dom.ts";

function isThumbnailTopicRow(
  element: Element,
  lines: readonly string[],
  last: string,
): boolean {
  return (
    Boolean(element.querySelector("img")) &&
    lines.length >= 2 &&
    last.length > 0 &&
    last.length <= 24 &&
    !SECTION_COUNT_PATTERN.test(last) &&
    !/^\d+\s+/.test(last) &&
    !ACTION_BUTTON_PATTERN.test(lines[0] || "")
  );
}

export function isSidebarTopicElement(element: Element): boolean {
  if (element.closest("header")) {
    return false;
  }

  const lines = elementTextLines(element);

  if (lines.length >= 2) {
    const last = lines.at(-1) || "";

    const hasTitle = lines.some(
      (line) =>
        !TOPIC_BADGE_PATTERN.test(line) &&
        !SECTION_COUNT_PATTERN.test(line) &&
        !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(line),
    );

    if (
      hasTitle &&
      (TOPIC_BADGE_PATTERN.test(last) ||
        isThumbnailTopicRow(element, lines, last))
    ) {
      return true;
    }
  }

  const combined = cleanText(lines.join(" "));

  return (
    TOPIC_BADGE_SUFFIX_PATTERN.test(combined) &&
    !ACTION_BUTTON_PATTERN.test(combined) &&
    !SECTION_COUNT_PATTERN.test(combined) &&
    !/\b\d+\s+(?:aulas?|lessons?|sess[oõ]es?|sessions?)\s*$/i.test(combined) &&
    !TOPIC_BADGE_PATTERN.test(combined)
  );
}

/** Returns the topic controls rendered by a sidebar-only track player. */
export function sidebarTopicButtons(): Element[] {
  return [
    ...document.querySelectorAll("aside button, [role=complementary] button"),
  ].filter((button) => isSidebarTopicElement(button));
}
