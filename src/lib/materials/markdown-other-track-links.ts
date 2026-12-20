import { isOtherTrackUrl } from "./linked-video.ts";
import { parseMarkdownHeadingLine } from "../shared/text-normalization.ts";

const MARKDOWN_LINK_TARGET_PATTERN = /\]\((https?:\/\/[^)\s]+)\)/g;

const HEADING_LINE_PATTERN = /^\s*#{1,6}\s+/;

const STANDALONE_BOLD_LABEL_PATTERN =
  /^\s*(?:\*\*|__)[^*_\n]+(?:\*\*|__):?\s*$/;

const GROUP_INTRO_LABELS = new Set([
  "para membros",
  "referências práticas",
  "referências praticas",
  "referencias práticas",
  "referencias praticas",
]);

function isGroupLabelLine(line: string): boolean {
  return STANDALONE_BOLD_LABEL_PATTERN.test(line) || isGroupIntroLabel(line);
}

function isGroupIntroLabel(line: string): boolean {
  const heading = parseMarkdownHeadingLine(line.trim());

  const label = (heading?.title || line.trim())
    .replace(/[*_~]/g, "")
    .replace(/:$/u, "")
    .trim()
    .toLowerCase();

  return GROUP_INTRO_LABELS.has(label);
}

function hasContinuationProse(lines: readonly string[]): boolean {
  return lines.some((line) => {
    if (isGroupIntroLabel(line)) {
      return false;
    }

    const withoutLinks = line.replace(
      /\[[^\][\n]*\]\(https?:\/\/[^)\s]+\)/g,
      "",
    );

    return Boolean(withoutLinks.replace(/[*_`~#>\-+:.\s]/g, "").trim());
  });
}

function isGroupBoundary(line: string): boolean {
  return (
    isGroupLabelLine(line) ||
    (HEADING_LINE_PATTERN.test(line) && !isGroupIntroLabel(line))
  );
}

function containsOtherTrackLink(line: string, pageUrl: string): boolean {
  return [...line.matchAll(MARKDOWN_LINK_TARGET_PATTERN)].some((match) =>
    isOtherTrackUrl(match[1], pageUrl),
  );
}

function markOtherTrackLines(
  lines: readonly string[],
  pageUrl: string,
): boolean[] {
  const state = { fence: false };

  return lines.map((line) => {
    if (/^\s*```/.test(line)) {
      state.fence = !state.fence;

      return false;
    }

    return !state.fence && containsOtherTrackLink(line, pageUrl);
  });
}

function summarizeGroupAfterLabel(
  lines: readonly string[],
  dropped: readonly boolean[],
  labelIndex: number,
): { readonly hasDropped: boolean; readonly hasKeptContent: boolean } {
  const summary = { hasDropped: false, hasKeptContent: false };

  for (const candidateIndex of lines.keys()) {
    if (candidateIndex <= labelIndex) {
      continue;
    }

    const line = lines[candidateIndex];

    if (dropped[candidateIndex]) {
      summary.hasDropped = true;
      continue;
    }

    if (isGroupBoundary(line)) {
      break;
    }

    if (line.trim()) {
      summary.hasKeptContent = true;
    }
  }

  return summary;
}

function dropOrphanedGroupLabels(
  lines: readonly string[],
  dropped: boolean[],
): void {
  const reversedIndices = [...lines.keys()].reverse();

  for (const index of reversedIndices) {
    if (dropped[index] || !isGroupLabelLine(lines[index])) {
      continue;
    }

    const { hasDropped, hasKeptContent } = summarizeGroupAfterLabel(
      lines,
      dropped,
      index,
    );

    if (hasDropped && !hasKeptContent) {
      dropped[index] = true;
    }
  }
}

/**
 * Removes Markdown lines linking to a different track's topics, sections, or
 * track home (such as `"Para membros #Other Topic"` membership promotions),
 * along with any group label whose only child items were removed. When removing
 * those links would leave no body content at all, preserves the original
 * Markdown only if the lines include continuation prose beyond links and group
 * intro labels.
 */
export function stripOtherTrackLinks(
  markdown: string,
  pageUrl: string | undefined,
): string {
  if (!markdown || !pageUrl) {
    return markdown;
  }

  const lines = markdown.split("\n");
  const dropped = markOtherTrackLines(lines, pageUrl);

  if (!dropped.includes(true)) {
    return markdown;
  }

  dropOrphanedGroupLabels(lines, dropped);

  const collapsed = lines
    .filter((_line, index) => !dropped[index])
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (collapsed) {
    return `${collapsed}\n`;
  }

  return hasContinuationProse(lines) ? markdown : "";
}
