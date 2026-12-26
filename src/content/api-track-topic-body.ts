import { isApiTrackPage } from "../lib/track/track-adapters.ts";

export function findApiTrackTopicBody(
  pageUrl: string,
  isOutsideTopicBody: (element: Element, boundary: Element | null) => boolean,
  commentsBoundary: Element | null,
): Element | null {
  if (!isApiTrackPage(pageUrl)) {
    return null;
  }

  // API Track pages render the Topic heading and body as siblings in a
  // Material UI container, without a rich-text editor marker.
  for (const heading of document.querySelectorAll("main h2.MuiTypography-h5")) {
    const body = heading.nextElementSibling;
    const root = heading.parentElement;

    if (
      root &&
      body?.matches("p.MuiTypography-body1") &&
      !heading.closest('[id^="list-content-"]') &&
      !isOutsideTopicBody(root, commentsBoundary)
    ) {
      return root;
    }
  }

  return null;
}
