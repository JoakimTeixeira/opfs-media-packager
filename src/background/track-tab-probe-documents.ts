import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { normalizeEmbedPlayerUrl } from "../lib/media/embed-player.ts";
import type { TrackTabProbeDependencies } from "./track-tab-probe-types.ts";
import type { TrackStreamSignal } from "./types.ts";

interface DocumentsOnlyProbeRuntime {
  readonly dependencies: TrackTabProbeDependencies;
  readonly scanId: string;
  readonly tabUrl: string;
  readonly progress: { activeWorkers: number };
  readonly finish: () => void;
}

export function handleDocumentsOnlyProbeTopic(
  runtime: DocumentsOnlyProbeRuntime,
  topicIndex: number,
  stream: TrackStreamSignal | null,
  partial: boolean,
  documents: TopicCompanionDocuments,
): boolean {
  const rawUrl =
    safeMediaUrl(stream?.mediaUrl) || safeMediaUrl(stream?.url) || "";

  const embedUrl = normalizeEmbedPlayerUrl(stream?.embedUrl) || "";

  if (rawUrl || embedUrl) {
    return false;
  }

  const { dependencies, progress } = runtime;

  const linkedTitle =
    typeof stream?.linkedTitle === "string" ? stream.linkedTitle : "";

  progress.activeWorkers += 1;

  const storeTopic = partial
    ? dependencies.storeDiscoveredTopic
    : dependencies.storeDiscoveredTopicAndAdvance;

  storeTopic(
      runtime.scanId,
      topicIndex,
      dependencies.documentsOnlyStream(
        topicIndex,
        safeMediaUrl(stream?.sourceUrl) || runtime.tabUrl,
        documents,
        linkedTitle,
      ),
    )
    .catch(() =>
      partial
        ? null
        : dependencies.incrementCheckedTopicCount(runtime.scanId),
    )
    .finally(() => {
      progress.activeWorkers -= 1;
      runtime.finish();
    });

  return true;
}
