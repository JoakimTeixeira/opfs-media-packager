interface EmbeddedPlayerReportDependencies {
  readonly hiddenOutlineFrame: boolean;
  readonly sentEmbedUrls: Set<string>;
  readonly activeTopicRoot: () => Element | null;
  readonly findCommentsBoundary: (root: Element) => Element | null;
  readonly isOutsideTopicBody: (
    element: Element,
    commentsBoundary: Element | null,
  ) => boolean;
  readonly resolveElementUrl: (rawUrl: string) => string;
  readonly normalizeEmbedUrl: (url: string) => string | null;
  readonly sendStream: (embedUrl: string, pageUrl: string) => void;
}

export function createEmbeddedPlayerReporter(
  dependencies: EmbeddedPlayerReportDependencies,
) {
  function report(force = false): void {
    if (
      dependencies.hiddenOutlineFrame ||
      globalThis.self !== globalThis.top
    ) {
      return;
    }

    const root = dependencies.activeTopicRoot();

    if (!root) {
      return;
    }

    const commentsBoundary = dependencies.findCommentsBoundary(root);

    for (const iframe of root.querySelectorAll("iframe[src]")) {
      if (dependencies.isOutsideTopicBody(iframe, commentsBoundary)) {
        continue;
      }

      const sourceUrl = dependencies.resolveElementUrl(
        iframe.getAttribute("src") || "",
      );

      const embedUrl = dependencies.normalizeEmbedUrl(sourceUrl);

      if (!embedUrl || (!force && dependencies.sentEmbedUrls.has(embedUrl))) {
        continue;
      }

      dependencies.sentEmbedUrls.add(embedUrl);
      dependencies.sendStream(embedUrl, location.href);
    }
  }

  return Object.freeze({ report });
}
