interface MarkdownLinkRange {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly href: string;
}

export function findHttpMarkdownLinkAt(
  line: string,
  bracketIndex: number,
  linkStart: number,
): MarkdownLinkRange | null {
  const labelEnd = line.indexOf("](", bracketIndex + 1);

  if (labelEnd === -1) {
    return null;
  }

  const targetStart = labelEnd + 2;

  if (line[targetStart] === "[") {
    const nestedLabelEnd = line.indexOf("](", targetStart + 1);

    if (nestedLabelEnd === -1) {
      return null;
    }

    const nestedTargetStart = nestedLabelEnd + 2;
    const nestedTargetLength = line.slice(nestedTargetStart).search(/[)\s]/u);

    const nestedTargetEnd =
      nestedTargetLength < 0
        ? line.length
        : nestedTargetStart + nestedTargetLength;

    const nestedTarget = line.slice(nestedTargetStart, nestedTargetEnd);

    if (
      !isHttpTarget(nestedTarget) ||
      line[nestedTargetEnd] !== ")" ||
      line[nestedTargetEnd + 1] !== ")"
    ) {
      return null;
    }

    const end = nestedTargetEnd + 2;

    return {
      start: linkStart,
      end,
      text: line.slice(linkStart, end),
      href: nestedTarget,
    };
  }

  const targetLength = line.slice(targetStart).search(/[)\s]/u);
  const targetEnd = targetLength < 0 ? line.length : targetStart + targetLength;
  const target = line.slice(targetStart, targetEnd);

  if (!isHttpTarget(target) || line[targetEnd] !== ")") {
    return null;
  }

  return {
    start: linkStart,
    end: targetEnd + 1,
    text: line.slice(linkStart, targetEnd + 1),
    href: target,
  };
}

function isHttpTarget(value: string): boolean {
  return value.startsWith("https://") || value.startsWith("http://");
}
