import { stripTrailingSiteSuffixes } from "../lib/track/track-plan.ts";

function isBackNavigationHeading(heading: string): boolean {
  return (
    /^(?:voltar\s+(?:para|ao|a|às|aos)\b|back\s+to\b)/i.test(heading) ||
    /^(?:voltar|back)$/i.test(heading)
  );
}

const cleanHeading = (value: string): string =>
  value.replace(/\s+/g, " ").trim();

export function firstNonEmptyHeading(
  root: ParentNode,
  selectors: readonly string[],
): string {
  return (
    selectors
      .flatMap((selector) => [...root.querySelectorAll(selector)])
      .map((heading) => cleanHeading(heading.textContent || ""))
      .find(
        (heading) =>
          Boolean(heading) && !isBackNavigationHeading(heading),
      ) || ""
  );
}

export function activeTopicDialogRoot(): Element | null {
  const dialogs = [
    ...document.querySelectorAll('dialog[open], [role="dialog"]'),
  ];

  return (
    dialogs.findLast((dialog) =>
      Boolean(
        dialog.querySelector(
          '[data-testid="tip-tap-editor-content"], [data-circle="rich-text-content"], [data-circle="event-body"], [data-testid="post-body"], media-theme, hls-video, video, h1, h2',
        ),
      ),
    ) || null
  );
}

export function activeTopicRoot(): Element | null {
  return (
    activeTopicDialogRoot() ||
    document.querySelector("main, [role=main]") ||
    document.body
  );
}

export function currentPageHeading(): string {
  const dialogRoot = activeTopicDialogRoot();

  const dialogHeading = dialogRoot
    ? firstNonEmptyHeading(dialogRoot, [
        '[data-circle="event-title"]',
        "h1",
        "h2",
      ])
    : "";

  if (dialogHeading) {
    return dialogHeading;
  }

  const mainHeading = firstNonEmptyHeading(document, [
    '[data-circle="event-title"]',
    "main h1, [role=main] h1",
    "main h2, [role=main] h2",
  ]);

  if (mainHeading && !isBackNavigationHeading(mainHeading)) {
    return mainHeading;
  }

  const headings = [...document.querySelectorAll("h1, h2")];

  for (const heading of headings) {
    if (heading.closest("aside, nav, header, [role=complementary]")) {
      continue;
    }

    const text = cleanHeading(heading.textContent || "");

    if (text && !isBackNavigationHeading(text)) {
      return text;
    }
  }

  return stripTrailingSiteSuffixes(document.title);
}
