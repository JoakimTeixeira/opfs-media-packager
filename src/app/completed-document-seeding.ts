import type { DownloadedDocumentRecord } from "./document-types.ts";
import {
  canonicalDocumentUrlKey,
  isExcalidrawSlidesUrl,
  type TopicFileAsset,
  type TopicLinkAsset,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";
import { assignExtraMaterialOrdinals } from "../lib/materials/extra-material.ts";
import { downloadSubfolderOrDefault } from "../lib/downloads/download-subfolder.ts";
import {
  fileAssetFallbackStem,
  peekUniqueDocumentFilename,
} from "./document-batch-state.ts";
import type { TrackTopicDownload } from "./track-download-types.ts";
import { isTopicAlreadyCompleted } from "./track-download-rules.ts";

interface CompletedDocumentSeedingDependencies {
  readonly downloadSubfolder: () => string;
  readonly existingDocumentFilenameOnDisk: (
    asset: TopicFileAsset,
    topicTitle: string,
    fallbackStem: string,
    usedFilenames: ReadonlySet<string>,
    folder?: string,
    ordinalBySource?: ReadonlyMap<string, number>,
  ) => string | null;
  readonly resolvedBatchAssetName: (
    topicTitle: string,
    rawName: string,
    extension: string,
    fallbackStem: string,
    sourceUrl?: string,
    ordinalBySource?: ReadonlyMap<string, number>,
  ) => string;
  readonly collectDocumentSourceUrls: (
    documents: TopicCompanionDocuments | undefined,
  ) => readonly (string | undefined)[];
  readonly isAlreadyDownloadedFile: (
    filename: string,
    folder?: string,
  ) => boolean;
}

interface CompletedTopicSeedContext {
  readonly topicTitle: string;
  readonly folderPath: readonly string[];
  readonly folder: string;
  readonly usedFilenames: Set<string>;
  readonly downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>;
  readonly ordinalBySource: ReadonlyMap<string, number>;
}

function seedTopicAssetRecord(
  asset: TopicFileAsset | TopicLinkAsset,
  filenameValue: string,
  folderPath: readonly string[],
  usedFilenames: Set<string>,
  downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
): void {
  const { url, kind } = asset;
  const fallbackUrl = "fallbackUrl" in asset ? asset.fallbackUrl : undefined;

  usedFilenames.add(filenameValue.toLowerCase());

  const primaryKey = canonicalDocumentUrlKey(url, kind);

  if (!primaryKey || downloadedDocumentsByKey.has(primaryKey)) {
    return;
  }

  const record: DownloadedDocumentRecord = {
    url,
    canonicalKey: primaryKey,
    kind,
    filename: filenameValue,
    folderPath: [...folderPath],
    status: "downloaded",
  };

  downloadedDocumentsByKey.set(primaryKey, record);

  const fallbackKey = fallbackUrl
    ? canonicalDocumentUrlKey(fallbackUrl, kind)
    : "";

  if (fallbackKey && fallbackKey !== primaryKey) {
    downloadedDocumentsByKey.set(fallbackKey, record);
  }
}

export function createCompletedDocumentSeeding(
  dependencies: CompletedDocumentSeedingDependencies,
) {
  const {
    downloadSubfolder,
    existingDocumentFilenameOnDisk,
    resolvedBatchAssetName,
    collectDocumentSourceUrls,
    isAlreadyDownloadedFile,
  } = dependencies;

  function seedCompletedTopicFileGroup(
    assets: readonly TopicFileAsset[],
    context: CompletedTopicSeedContext,
  ): void {
    const {
      topicTitle,
      folderPath,
      folder,
      usedFilenames,
      downloadedDocumentsByKey,
      ordinalBySource,
    } = context;

    for (const [index, asset] of assets.entries()) {
      const fallbackStem = fileAssetFallbackStem(asset.kind, index);

      const existingName = existingDocumentFilenameOnDisk(
        asset,
        topicTitle,
        fallbackStem,
        usedFilenames,
        folder,
        ordinalBySource,
      );

      if (!existingName) {
        continue;
      }

      seedTopicAssetRecord(
        asset,
        existingName,
        folderPath,
        usedFilenames,
        downloadedDocumentsByKey,
      );
    }
  }

  function seedCompletedTopicLinkGroup(
    assets: readonly TopicLinkAsset[],
    extensionForLink: (link: TopicLinkAsset) => string,
    prefix: string,
    context: CompletedTopicSeedContext,
  ): void {
    const {
      topicTitle,
      folderPath,
      folder,
      usedFilenames,
      downloadedDocumentsByKey,
      ordinalBySource,
    } = context;

    for (const [index, link] of assets.entries()) {
      const candidate = peekUniqueDocumentFilename(
        resolvedBatchAssetName(
          topicTitle,
          link.title,
          extensionForLink(link),
          `${prefix} ${index + 1}`,
          link.sourceUrl,
          ordinalBySource,
        ),
        usedFilenames,
      );

      if (!isAlreadyDownloadedFile(candidate, folder)) {
        continue;
      }

      seedTopicAssetRecord(
        link,
        candidate,
        folderPath,
        usedFilenames,
        downloadedDocumentsByKey,
      );
    }
  }

  function seedCompletedTrackDocuments(
    topics: readonly TrackTopicDownload[],
    completedIndices: ReadonlySet<number>,
    downloadedDocumentsByKey: Map<string, DownloadedDocumentRecord>,
  ): void {
    for (const topic of topics) {
      if (
        !isTopicAlreadyCompleted(topic, completedIndices) ||
        !topic.documents
      ) {
        continue;
      }

      const folderPath = topic.folderPath || [];

      const folder = downloadSubfolderOrDefault(
        [downloadSubfolder(), ...folderPath].filter(Boolean).join("/"),
      );

      const topicTitle = topic.title || "Topic";
      const usedFilenames = new Set<string>();

      const ordinalBySource = assignExtraMaterialOrdinals(
        (topic.extraVideos ?? []).map((extra) => extra.sourceUrl),
        (topic.documents.extraNotes ?? []).map((note) => note.sourceUrl),
        collectDocumentSourceUrls(topic.documents),
      ).bySource;

      const context: CompletedTopicSeedContext = {
        topicTitle,
        folderPath,
        folder,
        usedFilenames,
        downloadedDocumentsByKey,
        ordinalBySource,
      };

      seedCompletedTopicFileGroup(topic.documents.pdfs, context);

      seedCompletedTopicFileGroup(topic.documents.files ?? [], context);

      seedCompletedTopicFileGroup(topic.documents.images, context);

      seedCompletedTopicLinkGroup(
        topic.documents.diagrams,
        () => "svg",
        "Diagram",
        context,
      );

      seedCompletedTopicLinkGroup(
        topic.documents.slides,
        (link) => (isExcalidrawSlidesUrl(link.url) ? "pptx" : "pdf"),
        "Slides",
        context,
      );
    }
  }

  return Object.freeze({ seedCompletedTrackDocuments });
}
