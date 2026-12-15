const MIN_TRAILING_SPACES_FOR_HARD_BREAK_INDENT = 3;

export function cleanInlineBlockText(raw: string): string {
  const lines = raw.split("\n").map(normalizeTrailingHardBreakSpacing);

  const normalizedLines = lines.map((line, index) => {
    if (index === 0 || !lines[index - 1].endsWith("  ")) {
      return line;
    }

    const firstContentIndex = line
      .split("")
      .findIndex((character) => character !== " " && character !== "\t");

    return line.slice(firstContentIndex < 0 ? line.length : firstContentIndex);
  });

  return normalizedLines.join("\n").trim();
}

function normalizeTrailingHardBreakSpacing(line: string): string {
  const trailingWhitespaceLength = line
    .split("")
    .reverse()
    .findIndex((character) => character !== " " && character !== "\t");

  const trailingLength =
    trailingWhitespaceLength < 0 ? line.length : trailingWhitespaceLength;

  return trailingLength >= MIN_TRAILING_SPACES_FOR_HARD_BREAK_INDENT &&
    line.endsWith("  ")
    ? `${line.slice(0, line.length - trailingLength)}  `
    : line;
}
