import type { ExternalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import type { TrackProbeAttemptRuntime } from "./track-tab-probe-attempt.ts";

const MAX_UNRESOLVED_LINKS_PER_TOPIC = 5;

export function handleProbeDone(
  runtime: TrackProbeAttemptRuntime,
  unresolvedIndices: readonly unknown[],
  finish: (runtime: TrackProbeAttemptRuntime) => void,
  unresolvedLinks: ExternalRecord = {},
  rateLimited = false,
  unresolvedLinkLists: ExternalRecord = {},
): void {
  const { progress } = runtime;

  progress.probeDone = true;
  progress.rateLimited = Boolean(rateLimited);

  progress.unresolvedIndices = unresolvedIndices.filter(
    (index): index is number =>
      typeof index === "number" &&
      Number.isInteger(index) &&
      index >= 0 &&
      index < runtime.scan.topics.length,
  );

  progress.unresolvedLinks = Object.fromEntries(
    Object.entries(unresolvedLinks)
      .map(([key, value]): readonly [string, string | null] => [
        key,
        safeMediaUrl(value),
      ])
      .filter((entry): entry is readonly [string, string] => Boolean(entry[1])),
  );

  progress.unresolvedLinkLists = Object.fromEntries(
    Object.entries(unresolvedLinkLists)
      .map(([key, value]): readonly [string, readonly string[]] => [
        key,
        Array.isArray(value)
          ? value
              .map((item) => safeMediaUrl(item))
              .filter((item): item is string => Boolean(item))
              .slice(0, MAX_UNRESOLVED_LINKS_PER_TOPIC)
          : [],
      ])
      .filter(([, list]) => list.length > 0),
  );

  finish(runtime);
}
