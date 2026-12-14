import { scoreLinkedVideoUrl } from "../lib/materials/linked-video.ts";

export function scorePageLinkedVideoUrl(rawHref: string): number {
  return scoreLinkedVideoUrl(rawHref, location.href);
}

export function isOutsideTopicBody(
  element: Element,
  commentsBoundary: Element | null,
): boolean {
  if (
    element.closest(
      "header, nav, aside, footer, [role=complementary], [class*=comment], [data-testid*=comment]",
    )
  ) {
    return true;
  }

  return Boolean(
    commentsBoundary &&
    (commentsBoundary.contains(element) ||
      commentsBoundary.compareDocumentPosition(element) &
        Node.DOCUMENT_POSITION_FOLLOWING),
  );
}

export function findTopicCommentsBoundary(root: Element): Element | null {
  return (
    [...root.querySelectorAll("[role=tab], h2, h3, h4, section")].find(
      (element) =>
        /^(?:coment[áa]rios|comments)\b/i.test(
          (element.textContent || "").replace(/\s+/g, " ").trim(),
        ),
    ) || null
  );
}
