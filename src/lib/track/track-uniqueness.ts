import { normalizeTopicTitleKey } from "./track-plan.ts";
import { parseMarkdownHeadingLine } from "../shared/text-normalization.ts";

const MIN_SIGNIFICANT_TITLE_TOKEN_LENGTH = 3;

export interface TopicVideoIdentity {
  readonly key: string;
  readonly url?: string;
}

export interface TopicDocumentsIdentity {
  readonly markdown?: string;
}

export interface DiscoveredTopicIdentity {
  readonly topicIndex: number;
  readonly key: string;
  readonly url?: string;
  readonly extraVideos?: readonly TopicVideoIdentity[];
  readonly documents?: TopicDocumentsIdentity;
}

const DUPLICATE_MARKDOWN_MIN_LENGTH = 40;

/**
 * Collects every non-empty stream key already owned by topics other than
 * `topicIndex` so stale network responses cannot be attributed across topics.
 */
export function collectOtherTopicStreamKeys(
  discovered: readonly DiscoveredTopicIdentity[],
  topicIndex: number,
): ReadonlySet<string> {
  return new Set(
    discovered.flatMap((entry) => {
      if (entry.topicIndex === topicIndex) {
        return [];
      }

      const primaryStreamKeys = entry.url && entry.key ? [entry.key] : [];

      const extraStreamKeys = (entry.extraVideos || []).flatMap((extra) =>
        extra.url && extra.key ? [extra.key] : [],
      );

      return [...primaryStreamKeys, ...extraStreamKeys];
    }),
  );
}

/**
 * Reports whether an incoming playable stream already belongs to a different
 * topic in the same track scan.
 */
export function isDuplicateStreamForOtherTopic(
  discovered: readonly DiscoveredTopicIdentity[],
  topicIndex: number,
  stream: TopicVideoIdentity,
): boolean {
  if (!stream.url) {
    return false;
  }

  return collectOtherTopicStreamKeys(discovered, topicIndex).has(stream.key);
}

/**
 * Reports whether non-trivial DOM-extracted Markdown is an exact duplicate of
 * another topic's already captured companion documents in the same track scan.
 */
export function isDuplicateDocumentsForOtherTopic(
  discovered: readonly DiscoveredTopicIdentity[],
  topicIndex: number,
  documents: TopicDocumentsIdentity | null | undefined,
): boolean {
  const normalizedMarkdown = (documents?.markdown || "").trim();

  if (normalizedMarkdown.length < DUPLICATE_MARKDOWN_MIN_LENGTH) {
    return false;
  }

  return discovered.some(
    (entry) =>
      entry.topicIndex !== topicIndex &&
      (entry.documents?.markdown || "").trim() === normalizedMarkdown,
  );
}

const GENERIC_EXPECTED_TITLE_KEYS: ReadonlySet<string> = new Set([
  "",
  "topic",
  "video",
  "track stream",
  "detected hls manifest",
  "companion documents",
]);

function leadingMarkdownTitle(markdown: string): string {
  const firstLine = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);

  if (!firstLine) {
    return "";
  }

  const heading = parseMarkdownHeadingLine(firstLine);

  return heading?.level === 1 ? heading.title : "";
}

function significantTitleTokens(normalizedKey: string): readonly string[] {
  return normalizedKey
    .split(" ")
    .filter((token) => token.length >= MIN_SIGNIFICANT_TITLE_TOKEN_LENGTH);
}

/**
 * Reports whether Markdown's leading `# Heading` conflicts with the expected
 * topic or video title, indicating stale DOM content from another video.
 */
export function isMismatchedTopicMarkdownTitle(
  expectedTitle: string,
  documents: TopicDocumentsIdentity | null | undefined,
): boolean {
  const markdownTitle = leadingMarkdownTitle(documents?.markdown || "");

  if (!markdownTitle) {
    return false;
  }

  const expectedKey = normalizeTopicTitleKey(expectedTitle);
  const markdownKey = normalizeTopicTitleKey(markdownTitle);

  if (!markdownKey || GENERIC_EXPECTED_TITLE_KEYS.has(expectedKey)) {
    return false;
  }

  if (
    markdownKey === expectedKey ||
    markdownKey.includes(expectedKey) ||
    expectedKey.includes(markdownKey)
  ) {
    return false;
  }

  const expectedTokens = significantTitleTokens(expectedKey);
  const markdownTokens = significantTitleTokens(markdownKey);

  if (!expectedTokens.length || !markdownTokens.length) {
    return false;
  }

  const [shorterTitleTokens, longerTitleTokens] =
    expectedTokens.length <= markdownTokens.length
      ? [expectedTokens, markdownTokens]
      : [markdownTokens, expectedTokens];

  const longerTitleTokenSet = new Set(longerTitleTokens);

  const sharedTokenCount = shorterTitleTokens.filter((token) =>
    longerTitleTokenSet.has(token),
  ).length;

  return sharedTokenCount * 2 < shorterTitleTokens.length;
}
