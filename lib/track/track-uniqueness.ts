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
      if (entry.topicIndex === topicIndex) return [];

      const primary = entry.url && entry.key ? [entry.key] : [];

      const extras = (entry.extraVideos || []).flatMap((extra) =>
        extra.url && extra.key ? [extra.key] : [],
      );

      return [...primary, ...extras];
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
  if (!stream.url) return false;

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
  const normalized = (documents?.markdown || "").trim();

  if (normalized.length < DUPLICATE_MARKDOWN_MIN_LENGTH) return false;

  return discovered.some(
    (entry) =>
      entry.topicIndex !== topicIndex &&
      (entry.documents?.markdown || "").trim() === normalized,
  );
}
