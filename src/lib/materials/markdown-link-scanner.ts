interface HttpMarkdownLinkRange {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly href: string;
}

export function findHttpMarkdownLinkAt(
  markdownLine: string,
  openingBracketIndex: number,
  linkStartIndex: number,
): HttpMarkdownLinkRange | null {
  const labelEndIndex = markdownLine.indexOf("](", openingBracketIndex + 1);

  if (labelEndIndex === -1) {
    return null;
  }

  const targetStartIndex = labelEndIndex + 2;

  if (markdownLine[targetStartIndex] === "[") {
    const nestedLabelEndIndex = markdownLine.indexOf(
      "](",
      targetStartIndex + 1,
    );

    if (nestedLabelEndIndex === -1) {
      return null;
    }

    const nestedTargetStartIndex = nestedLabelEndIndex + 2;

    const nestedTargetDelimiterOffset = markdownLine
      .slice(nestedTargetStartIndex)
      .search(/[)\s]/u);

    const nestedTargetEndIndex =
      nestedTargetDelimiterOffset < 0
        ? markdownLine.length
        : nestedTargetStartIndex + nestedTargetDelimiterOffset;

    const nestedTargetUrl = markdownLine.slice(
      nestedTargetStartIndex,
      nestedTargetEndIndex,
    );

    if (
      !isHttpLinkTarget(nestedTargetUrl) ||
      markdownLine[nestedTargetEndIndex] !== ")" ||
      markdownLine[nestedTargetEndIndex + 1] !== ")"
    ) {
      return null;
    }

    const end = nestedTargetEndIndex + 2;

    return {
      start: linkStartIndex,
      end,
      text: markdownLine.slice(linkStartIndex, end),
      href: nestedTargetUrl,
    };
  }

  const targetDelimiterOffset = markdownLine
    .slice(targetStartIndex)
    .search(/[)\s]/u);

  const targetEndIndex =
    targetDelimiterOffset < 0
      ? markdownLine.length
      : targetStartIndex + targetDelimiterOffset;

  const targetUrl = markdownLine.slice(targetStartIndex, targetEndIndex);

  if (!isHttpLinkTarget(targetUrl) || markdownLine[targetEndIndex] !== ")") {
    return null;
  }

  return {
    start: linkStartIndex,
    end: targetEndIndex + 1,
    text: markdownLine.slice(linkStartIndex, targetEndIndex + 1),
    href: targetUrl,
  };
}

function isHttpLinkTarget(targetUrl: string): boolean {
  return targetUrl.startsWith("https://") || targetUrl.startsWith("http://");
}
