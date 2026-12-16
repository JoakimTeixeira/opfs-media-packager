import type { TopicCompanionDocuments } from "../lib/materials/topic-assets.ts";
import type {
  ProbeJob,
  ProbeStreamFactory,
  ProbedStream,
  TrackProbeTopicStorage,
  TrackScan,
} from "./types.ts";

interface ProbeJobStreamDependencies {
  readonly job: ProbeJob;
  readonly sourceUrl: string;
  readonly tabId: number;
  readonly ruleId: number;
  readonly title: string;
  readonly buildProbedStream: ProbeStreamFactory;
  readonly resolveEmbedPlayerStream: ProbeStreamFactory;
}

function resolveProbeJobStream({
  job,
  sourceUrl,
  tabId,
  ruleId,
  title,
  buildProbedStream,
  resolveEmbedPlayerStream,
}: ProbeJobStreamDependencies): Promise<ProbedStream | null> {
  if (job.rawUrl) {
    return buildProbedStream(
      job.rawUrl,
      job.sourceUrl || sourceUrl,
      job.subtitles,
      ruleId,
      title,
      tabId,
    );
  }

  if (!job.embedUrl) {
    return Promise.resolve(null);
  }

  return resolveEmbedPlayerStream(
    job.embedUrl,
    job.sourceUrl || sourceUrl,
    job.subtitles,
    ruleId,
    title,
    tabId,
  );
}

interface InspectProbeJobDependencies
  extends Omit<ProbeJobStreamDependencies, "title">, TrackProbeTopicStorage {
  readonly scan: TrackScan;
  readonly scanId: string;
}

export async function inspectProbeJob({
  job,
  scan,
  scanId,
  sourceUrl,
  tabId,
  ruleId,
  incrementCheckedTopicCount,
  storeDiscoveredTopic,
  storeDiscoveredTopicAndAdvance,
  documentsOnlyStream,
  buildProbedStream,
  resolveEmbedPlayerStream,
}: InspectProbeJobDependencies): Promise<void> {
  const topicTitle = scan.topics[job.topicIndex]?.fileTitle || "";

  const built = await resolveProbeJobStream({
    job,
    sourceUrl,
    tabId,
    ruleId,
    title: `${topicTitle} ${scan.title || ""}`,
    buildProbedStream,
    resolveEmbedPlayerStream,
  });

  if (!built && !job.documents) {
    if (!job.partial) {
      await incrementCheckedTopicCount(scanId);
    }

    return;
  }

  const entryStream = built
    ? {
        ...built,
        ...(job.linkedTitle ? { linkedTitle: job.linkedTitle } : {}),
        ...(job.documents ? { documents: job.documents } : {}),
      }
    : documentsOnlyStream(
        job.topicIndex,
        job.sourceUrl || sourceUrl,
        job.documents as TopicCompanionDocuments,
        job.linkedTitle,
      );

  const storeTopic = job.partial
    ? storeDiscoveredTopic
    : storeDiscoveredTopicAndAdvance;

  await storeTopic(scanId, job.topicIndex, entryStream);
}
