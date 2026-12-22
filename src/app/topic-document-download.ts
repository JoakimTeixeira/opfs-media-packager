import type {
  DocumentBatchContext,
  DownloadedDocumentRecord,
} from "./document-types.ts";
import {
  beginDocumentResource,
  peekUniqueDocumentFilename,
  runOptionalDocumentStep,
  settleDocumentResource,
  uniqueDocumentFilename,
} from "./document-batch-state.ts";
import { assignExtraMaterialOrdinals } from "../lib/materials/extra-material.ts";
import {
  canonicalDocumentUrlKey,
  countTopicCompanionDocuments,
  prefixedDocumentFilename,
  type TopicCompanionDocuments,
} from "../lib/materials/topic-assets.ts";

const MAX_DOCUMENT_WARNING_NAMES = 3;

import {
  annotateMarkdownWithDownloadedArtifacts,
  cleanTopicMarkdown,
} from "../lib/materials/topic-markdown.ts";
import type { TopicResourceDownloadOptions } from "./track-download-types.ts";
import { repairDoubleEncodedUtf8 } from "../lib/subtitles/subtitle-encoding.ts";
import {
  documentContentKey,
  rememberDocumentContent,
  savedDocumentContent,
  reuseDocumentContent,
} from "./document-content-identity.ts";

type TopicDocumentDownloadOptions = TopicResourceDownloadOptions;

function createDocumentBatchContext(
  topicTitle: string,
  signal: AbortSignal,
  extraOrdinals: ReturnType<typeof assignExtraMaterialOrdinals>,
  options?: TopicDocumentDownloadOptions,
): DocumentBatchContext {
  return {
    topicTitle,
    topicOrder: options?.topicOrder ?? 0,
    extraNoteOrdinals: extraOrdinals.notes,
    ordinalBySource: extraOrdinals.bySource,
    signal,
    usedFilenames: new Set<string>(),
    downloadedDocumentsByKey:
      options?.downloadedDocumentsByKey ??
      new Map<string, DownloadedDocumentRecord>(),
    topicArtifacts: [],
    currentFolderPath: options?.currentFolderPath ?? [],
    warnings: [],
    resourceIdFor: options?.resourceIdFor ?? (() => null),
    onResourceState: options?.onResourceState ?? (() => {}),
    activeResourceId: null,
    onStepDone: options?.onStepDone,
    onDocumentFailed: options?.onDocumentFailed,
    retryDelayMs: options?.retryDelayMs,
  };
}

function addSavedVideoArtifacts(
  context: DocumentBatchContext,
  savedVideos: TopicDocumentDownloadOptions["savedVideos"],
): void {
  for (const savedVideo of savedVideos ?? []) {
    if (savedVideo.sourceUrl && savedVideo.filename) {
      context.topicArtifacts.push({
        kind: "video",
        url: savedVideo.sourceUrl,
        filename: savedVideo.filename,
        ...(savedVideo.alreadyDownloaded ? { alreadyDownloaded: true } : {}),
      });
    }
  }
}

function reportDocumentWarnings(
  warnings: readonly string[],
  setWarningMessage: (message: string) => void,
): void {
  if (!warnings.length) {
    return;
  }

  setWarningMessage(
    `Skipped ${warnings.length} unavailable document${warnings.length === 1 ? "" : "s"} (${warnings.slice(0, MAX_DOCUMENT_WARNING_NAMES).join(", ")}).`,
  );
}

interface TopicDocumentDownloadDependencies {
  readonly downloadFiles: (
    files: TopicCompanionDocuments["pdfs"],
    context: DocumentBatchContext,
    kind: "pdf" | "document" | "image",
  ) => Promise<number>;
  readonly downloadLinks: (
    links: readonly NonNullable<TopicCompanionDocuments["diagrams"]>[number][],
    context: DocumentBatchContext,
  ) => Promise<number>;
  readonly downloadNotes: (
    notes: NonNullable<TopicCompanionDocuments["extraNotes"]>,
    context: DocumentBatchContext,
    artifacts: DocumentBatchContext["topicArtifacts"],
  ) => Promise<number>;
  readonly collectDocumentSourceUrls: (
    documents: TopicCompanionDocuments | undefined,
  ) => readonly (string | undefined)[];
  readonly saveBrowserDownload: (
    contents: Blob | Uint8Array | string,
    outputName: string,
    type: string,
    signal?: AbortSignal,
  ) => Promise<string>;
  readonly isAlreadyDownloadedFile: (filename: string) => boolean;
  readonly setWarningMessage: (message: string) => void;
}

export function createTopicDocumentDownloadService({
  downloadFiles,
  downloadLinks,
  downloadNotes,
  collectDocumentSourceUrls,
  saveBrowserDownload,
  isAlreadyDownloadedFile,
  setWarningMessage,
}: TopicDocumentDownloadDependencies) {
  async function saveMainTopicMarkdown(
    topicTitle: string,
    markdown: string,
    context: DocumentBatchContext,
  ): Promise<number> {
    const repairedMarkdown = cleanTopicMarkdown(
      repairDoubleEncodedUtf8(markdown),
    );

    if (!repairedMarkdown.trim()) {
      return 0;
    }

    beginDocumentResource(context, "markdown", 0);

    const contentKey = await documentContentKey("note", repairedMarkdown);
    const savedContent = savedDocumentContent(context, contentKey);

    if (savedContent) {
      const { reused } = reuseDocumentContent(context, savedContent, "note");

      settleDocumentResource(context, "completed", reused);
      context.onStepDone?.();

      return 0;
    }

    const plannedNoteName = peekUniqueDocumentFilename(
      prefixedDocumentFilename(topicTitle, topicTitle, "md"),
      context.usedFilenames,
    );

    if (isAlreadyDownloadedFile(plannedNoteName)) {
      context.usedFilenames.add(plannedNoteName.toLowerCase());
      rememberDocumentContent(context, contentKey, "note", plannedNoteName);
      settleDocumentResource(context, "completed", "Already present on disk");
      context.onStepDone?.();

      return 0;
    }

    const annotatedMarkdown = annotateMarkdownWithDownloadedArtifacts(
      repairedMarkdown,
      context.topicArtifacts,
      canonicalDocumentUrlKey,
    );

    return runOptionalDocumentStep("Page notes", context, async () => {
      const targetName = uniqueDocumentFilename(
        prefixedDocumentFilename(topicTitle, topicTitle, "md"),
        context.usedFilenames,
      );

      const savedName = await saveBrowserDownload(
        annotatedMarkdown,
        targetName,
        "text/markdown;charset=utf-8",
      );

      rememberDocumentContent(context, contentKey, "note", savedName);
    });
  }

  async function downloadTopicCompanionDocuments(
    topicTitle: string,
    documents: TopicCompanionDocuments | undefined,
    signal: AbortSignal,
    options?: TopicDocumentDownloadOptions,
  ): Promise<number> {
    if (!documents || !countTopicCompanionDocuments(documents)) {
      return 0;
    }

    const extraOrdinals = assignExtraMaterialOrdinals(
      options?.extraVideoSources ?? [],
      (documents.extraNotes ?? []).map((note) => note.sourceUrl),
      collectDocumentSourceUrls(documents),
    );

    const context = createDocumentBatchContext(
      topicTitle,
      signal,
      extraOrdinals,
      options,
    );

    const counts = { saved: 0 };

    addSavedVideoArtifacts(context, options?.savedVideos);

    counts.saved += await downloadFiles(documents.pdfs, context, "pdf");

    counts.saved += await downloadFiles(
      documents.files ?? [],
      context,
      "document",
    );

    counts.saved += await downloadFiles(documents.images, context, "image");
    counts.saved += await downloadLinks(documents.diagrams, context);
    counts.saved += await downloadLinks(documents.slides, context);

    const fileAndLinkArtifacts = context.topicArtifacts.filter(
      (artifact) => artifact.kind !== "video",
    );

    counts.saved += await downloadNotes(
      documents.extraNotes ?? [],
      context,
      fileAndLinkArtifacts,
    );

    counts.saved += await saveMainTopicMarkdown(
      topicTitle,
      documents.markdown,
      context,
    );

    reportDocumentWarnings(context.warnings, setWarningMessage);

    return counts.saved;
  }

  return Object.freeze({ downloadTopicCompanionDocuments });
}
