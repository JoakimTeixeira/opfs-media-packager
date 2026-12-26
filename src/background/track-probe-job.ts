import { normalizeEmbedPlayerUrl } from "../lib/media/embed-player.ts";
import { isBunnyPlayerUrl } from "../lib/media/embed-player-url.ts";
import { resolveApiTrackBunnyPlayer } from "./api-track-bunny-player.ts";
import { externalRecord } from "../lib/security/external-values.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import { validatedDocumentsRecord } from "./document-validation.ts";
import type {
  ProbeJob,
  ProbeStreamFactory,
  ProbedStream,
  SubtitleCandidate,
  SupplementaryProbeJob,
  TrackProbeTopicStorage,
  TrackScan,
} from "./types.ts";

function buildSupplementaryProbeJob(
  entry: Readonly<Record<string, unknown>>,
  rawUrl: string,
  embedUrl: string,
  documents: ReturnType<typeof validatedDocumentsRecord>,
): SupplementaryProbeJob {
  const subtitles = Array.isArray(entry.subtitles)
    ? (entry.subtitles as SubtitleCandidate[])
    : [];

  return Object.freeze({
    rawUrl,
    ...(embedUrl ? { embedUrl } : {}),
    subtitles,
    linkedTitle: typeof entry.linkedTitle === "string" ? entry.linkedTitle : "",
    sourceUrl: safeMediaUrl(entry.sourceUrl) || "",
    ...(documents ? { documents } : {}),
  });
}

function normalizeSupplementaryProbeJob(
  rawItem: unknown,
): SupplementaryProbeJob | null {
  const entry = externalRecord(rawItem);

  if (!entry) {
    return null;
  }

  const rawUrl = safeMediaUrl(entry.mediaUrl) || safeMediaUrl(entry.url) || "";
  const embedUrl = normalizeEmbedPlayerUrl(entry.embedUrl) || "";
  const documents = validatedDocumentsRecord(entry.documents);

  if (!rawUrl && !embedUrl && !documents) {
    return null;
  }

  return buildSupplementaryProbeJob(entry, rawUrl, embedUrl, documents);
}

export function normalizeSupplementaryProbeJobs(
  rawStreams: unknown,
): readonly SupplementaryProbeJob[] {
  if (!Array.isArray(rawStreams)) {
    return [];
  }

  return rawStreams
    .map(normalizeSupplementaryProbeJob)
    .filter((entry): entry is SupplementaryProbeJob => entry !== null);
}

interface ProbeJobStreamDependencies {
  readonly job: SupplementaryProbeJob;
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
  const bunnyPlayerUrl = [job.embedUrl, job.rawUrl].find(isBunnyPlayerUrl);

  if (bunnyPlayerUrl) {
    return resolveEmbedPlayerStream(
      bunnyPlayerUrl,
      job.sourceUrl || sourceUrl,
      job.subtitles,
      ruleId,
      title,
      tabId,
    );
  }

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
  extends
    Omit<ProbeJobStreamDependencies, "job" | "title">,
    TrackProbeTopicStorage {
  readonly job: ProbeJob;
  readonly scan: TrackScan;
  readonly scanId: string;
}

function buildProbeEntryStream(
  item: SupplementaryProbeJob,
  built: ProbedStream | null,
  topicIndex: number,
  sourceUrl: string,
  documentsOnlyStream: TrackProbeTopicStorage["documentsOnlyStream"],
): ProbedStream | null {
  if (built) {
    return {
      ...built,
      ...(item.linkedTitle ? { linkedTitle: item.linkedTitle } : {}),
      ...(item.documents ? { documents: item.documents } : {}),
    };
  }

  if (!item.documents) {
    return null;
  }

  return documentsOnlyStream(
    topicIndex,
    item.sourceUrl || sourceUrl,
    item.documents,
    item.linkedTitle,
  );
}

async function storeSupplementaryProbeJobs(
  supplementaryStreams: readonly SupplementaryProbeJob[],
  context: {
    readonly scanId: string;
    readonly topicIndex: number;
    readonly sourceUrl: string;
    readonly tabId: number;
    readonly ruleId: number;
    readonly streamTitle: string;
    readonly buildProbedStream: ProbeStreamFactory;
    readonly resolveEmbedPlayerStream: ProbeStreamFactory;
    readonly documentsOnlyStream: TrackProbeTopicStorage["documentsOnlyStream"];
    readonly storeDiscoveredTopic: TrackProbeTopicStorage["storeDiscoveredTopic"];
  },
): Promise<void> {
  for (const supplementaryJob of supplementaryStreams) {
    const supplementaryBuilt = await resolveProbeJobStream({
      job: supplementaryJob,
      sourceUrl: context.sourceUrl,
      tabId: context.tabId,
      ruleId: context.ruleId,
      title: supplementaryJob.linkedTitle || context.streamTitle,
      buildProbedStream: context.buildProbedStream,
      resolveEmbedPlayerStream: context.resolveEmbedPlayerStream,
    });

    const supplementaryEntry = buildProbeEntryStream(
      supplementaryJob,
      supplementaryBuilt,
      context.topicIndex,
      context.sourceUrl,
      context.documentsOnlyStream,
    );

    if (!supplementaryEntry) {
      continue;
    }

    await context.storeDiscoveredTopic(
      context.scanId,
      context.topicIndex,
      supplementaryEntry,
      { appendDistinctVideo: true, linkedPostMode: true },
    );
  }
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
  const streamTitle = `${topicTitle} ${scan.title || ""}`;
  const topicUrl = scan.topics[job.topicIndex]?.url || "";

  const playerUrl = job.embedUrl
    ? ""
    : await resolveApiTrackBunnyPlayer(job.rawUrl, topicUrl, tabId);

  const resolvedJob = playerUrl ? { ...job, embedUrl: playerUrl } : job;

  const built = await resolveProbeJobStream({
    job: resolvedJob,
    sourceUrl,
    tabId,
    ruleId,
    title: streamTitle,
    buildProbedStream,
    resolveEmbedPlayerStream,
  });

  const entryStream = buildProbeEntryStream(
    job,
    built,
    job.topicIndex,
    sourceUrl,
    documentsOnlyStream,
  );

  if (!entryStream) {
    if (!job.partial) {
      await incrementCheckedTopicCount(scanId);
    }

    return;
  }

  if (!job.supplementaryStreams?.length) {
    const storeTopic = job.partial
      ? storeDiscoveredTopic
      : storeDiscoveredTopicAndAdvance;

    await storeTopic(scanId, job.topicIndex, entryStream);

    return;
  }

  await storeDiscoveredTopic(scanId, job.topicIndex, entryStream);

  await storeSupplementaryProbeJobs(job.supplementaryStreams, {
    scanId,
    topicIndex: job.topicIndex,
    sourceUrl,
    tabId,
    ruleId,
    streamTitle,
    buildProbedStream,
    resolveEmbedPlayerStream,
    documentsOnlyStream,
    storeDiscoveredTopic,
  });

  if (!job.partial) {
    await incrementCheckedTopicCount(scanId);
  }
}
