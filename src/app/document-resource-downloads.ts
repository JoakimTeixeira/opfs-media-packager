import { fetchDocumentFile } from "./document-fetch.ts";
import {
  beginDocumentResource,
  fileAssetFallbackStem,
  peekUniqueDocumentFilename,
  recordFailedDocument,
  recordSavedDocument,
  runOptionalDocumentStep,
  settleDocumentResource,
  throwIfAborted,
  tryReuseDownloadedDocument,
  uniqueDocumentFilename,
} from "./document-batch-state.ts";
import {
  cleanTopicMarkdown,
  annotateMarkdownWithDownloadedArtifacts,
  type DownloadedArtifactAnnotation,
} from "../lib/materials/topic-markdown.ts";
import {
  canonicalDocumentUrlKey,
  isExcalidrawSlidesUrl,
  prefixedDocumentFilename,
  type TopicFileAsset,
  type TopicLinkAsset,
  type TopicMarkdownNote,
} from "../lib/materials/topic-assets.ts";
import { resolvedFileAssetFormat } from "./document-format.ts";
import { repairDoubleEncodedUtf8 } from "../lib/subtitles/subtitle-encoding.ts";
import { extraMaterialLabel } from "../lib/materials/extra-material.ts";
import type { DocumentBatchContext } from "./document-types.ts";
import { type createDocumentExportService } from "./document-export.ts";

type DocumentExportService = ReturnType<typeof createDocumentExportService>;

interface DocumentResourceDownloadDependencies {
  readonly documentExport: DocumentExportService;
  readonly saveBrowserDownload: (
    content: Uint8Array | string,
    filename: string,
    mimeType: string,
  ) => Promise<string>;
  readonly currentDownloadSubfolder: () => string;
  readonly isAlreadyDownloadedFile: (
    filename: string,
    folder?: string,
  ) => boolean;
}

async function downloadDocumentFiles(
  dependencies: DocumentResourceDownloadDependencies,
  assets: readonly TopicFileAsset[],
  context: DocumentBatchContext,
  resourceKind: "pdf" | "image" | "document",
): Promise<number> {
  const {
    documentExport,
    saveBrowserDownload,
    currentDownloadSubfolder,
    isAlreadyDownloadedFile,
  } = dependencies;

  const { resolvedBatchAssetName, existingDocumentFilenameOnDisk } =
    documentExport;

  const counter = { saved: 0 };

  for (const [index, asset] of assets.entries()) {
    throwIfAborted(context.signal);
    beginDocumentResource(context, resourceKind, index);
    const fallbackStem = fileAssetFallbackStem(asset.kind, index);

    const lookup = tryReuseDownloadedDocument(
      asset.url,
      asset.kind,
      asset.fallbackUrl,
      context,
    );

    if (lookup.reused) {
      settleDocumentResource(context, "skipped");

      continue;
    }

    const existingOnDisk = existingDocumentFilenameOnDisk(
      asset,
      context.topicTitle,
      fallbackStem,
      context.usedFilenames,
      currentDownloadSubfolder(),
      context.ordinalBySource,
    );

    if (existingOnDisk) {
      context.usedFilenames.add(existingOnDisk.toLowerCase());

      recordSavedDocument(
        asset.url,
        asset.kind,
        asset.fallbackUrl,
        existingOnDisk,
        lookup,
        context,
        true,
      );

      settleDocumentResource(context, "skipped");
      context.onStepDone?.();
      continue;
    }

    counter.saved += await runOptionalDocumentStep(
      asset.filename || fallbackStem,
      context,
      async () => {
        const { bytes, contentType } = await fetchDocumentFile(
          asset,
          context.signal,
          (percentage) =>
            context.onResourceState(
              context.activeResourceId,
              "downloading",
              percentage,
            ),
        );

        const { extension, mimeType } = resolvedFileAssetFormat(
          asset.kind,
          asset.filename,
          contentType,
        );

        const targetName = uniqueDocumentFilename(
          resolvedBatchAssetName(
            context.topicTitle,
            asset.filename,
            extension,
            fallbackStem,
            asset.sourceUrl,
            context.ordinalBySource,
          ),
          context.usedFilenames,
        );

        const existsOnDisk = isAlreadyDownloadedFile(targetName);

        const savedName = existsOnDisk
          ? targetName
          : await saveBrowserDownload(bytes, targetName, mimeType);

        context.usedFilenames.add(savedName.toLowerCase());

        recordSavedDocument(
          asset.url,
          asset.kind,
          asset.fallbackUrl,
          savedName,
          lookup,
          context,
          existsOnDisk,
        );
      },
      () => recordFailedDocument(asset.url, asset.kind, lookup, context),
    );
  }

  return counter.saved;
}

async function downloadDocumentLinks(
  dependencies: DocumentResourceDownloadDependencies,
  links: readonly TopicLinkAsset[],
  context: DocumentBatchContext,
): Promise<number> {
  const { documentExport, saveBrowserDownload, isAlreadyDownloadedFile } =
    dependencies;

  const { resolvedBatchAssetName, exportLinkPayload } = documentExport;

  const counter = { saved: 0 };

  for (const [index, link] of links.entries()) {
    throwIfAborted(context.signal);
    beginDocumentResource(context, link.kind, index);
    const labelPrefix = link.kind === "diagram" ? "Diagram" : "Slides";
    const fallbackStem = `${labelPrefix} ${index + 1}`;

    const defaultSlidesExtension = isExcalidrawSlidesUrl(link.url)
      ? "pptx"
      : "pdf";

    const extension = link.kind === "diagram" ? "svg" : defaultSlidesExtension;

    const lookup = tryReuseDownloadedDocument(
      link.url,
      link.kind,
      undefined,
      context,
    );

    if (lookup.reused) {
      settleDocumentResource(context, "skipped");

      continue;
    }

    const plannedName = peekUniqueDocumentFilename(
      resolvedBatchAssetName(
        context.topicTitle,
        link.title,
        extension,
        fallbackStem,
        link.sourceUrl,
        context.ordinalBySource,
      ),
      context.usedFilenames,
    );

    if (isAlreadyDownloadedFile(plannedName)) {
      context.usedFilenames.add(plannedName.toLowerCase());

      recordSavedDocument(
        link.url,
        link.kind,
        undefined,
        plannedName,
        lookup,
        context,
        true,
      );

      settleDocumentResource(context, "skipped");
      context.onStepDone?.();
      continue;
    }

    counter.saved += await runOptionalDocumentStep(
      link.title || fallbackStem,
      context,
      async () => {
        const exported = await exportLinkPayload(link, context.signal);

        throwIfAborted(context.signal);

        const targetName = uniqueDocumentFilename(
          resolvedBatchAssetName(
            context.topicTitle,
            link.title,
            exported.extension,
            fallbackStem,
            link.sourceUrl,
            context.ordinalBySource,
          ),
          context.usedFilenames,
        );

        const savedName = await saveBrowserDownload(
          exported.contents,
          targetName,
          exported.mime,
        );

        context.usedFilenames.add(savedName.toLowerCase());

        recordSavedDocument(
          link.url,
          link.kind,
          undefined,
          savedName,
          lookup,
          context,
        );
      },
      () => recordFailedDocument(link.url, link.kind, lookup, context),
    );
  }

  return counter.saved;
}

async function downloadDocumentNotes(
  dependencies: DocumentResourceDownloadDependencies,
  notes: readonly TopicMarkdownNote[],
  context: DocumentBatchContext,
  baseArtifacts: readonly DownloadedArtifactAnnotation[],
): Promise<number> {
  const { saveBrowserDownload, isAlreadyDownloadedFile } = dependencies;

  const counter = { saved: 0 };

  for (const [index, note] of notes.entries()) {
    throwIfAborted(context.signal);
    beginDocumentResource(context, "markdown", index + 1);
    const noteUrl = note.sourceUrl?.trim() || "";
    const noteLabel = note.title || `Note ${index + 1}`;

    const lookup = noteUrl
      ? tryReuseDownloadedDocument(noteUrl, "note", undefined, context)
      : null;

    if (lookup?.reused) {
      settleDocumentResource(context, "skipped");

      continue;
    }

    const repairedNote = cleanTopicMarkdown(
      repairDoubleEncodedUtf8(note.markdown),
    );

    if (!repairedNote.trim()) {
      settleDocumentResource(context, "skipped");

      continue;
    }

    const noteStem = extraMaterialLabel(
      context.topicTitle,
      context.extraNoteOrdinals[index] ?? index + 1,
      note.title,
    );

    const plannedName = peekUniqueDocumentFilename(
      prefixedDocumentFilename("", noteStem, "md", `Note ${index + 1}`),
      context.usedFilenames,
    );

    if (isAlreadyDownloadedFile(plannedName)) {
      context.usedFilenames.add(plannedName.toLowerCase());

      if (noteUrl && lookup) {
        recordSavedDocument(
          noteUrl,
          "note",
          undefined,
          plannedName,
          lookup,
          context,
          true,
        );
      }

      context.onStepDone?.();
      settleDocumentResource(context, "skipped");
      continue;
    }

    const annotatedNote = annotateMarkdownWithDownloadedArtifacts(
      repairedNote,
      baseArtifacts,
      canonicalDocumentUrlKey,
    );

    counter.saved += await runOptionalDocumentStep(
      noteLabel,
      context,
      async () => {
        const targetName = uniqueDocumentFilename(
          prefixedDocumentFilename("", noteStem, "md", `Note ${index + 1}`),
          context.usedFilenames,
        );

        const savedName = await saveBrowserDownload(
          annotatedNote,
          targetName,
          "text/markdown;charset=utf-8",
        );

        context.usedFilenames.add(savedName.toLowerCase());

        if (noteUrl && lookup) {
          recordSavedDocument(
            noteUrl,
            "note",
            undefined,
            savedName,
            lookup,
            context,
          );
        }
      },
      lookup
        ? () => recordFailedDocument(noteUrl, "note", lookup, context)
        : undefined,
    );
  }

  return counter.saved;
}

export function createDocumentResourceDownloads(
  dependencies: DocumentResourceDownloadDependencies,
) {
  return Object.freeze({
    downloadDocumentFiles: downloadDocumentFiles.bind(null, dependencies),
    downloadDocumentLinks: downloadDocumentLinks.bind(null, dependencies),
    downloadDocumentNotes: downloadDocumentNotes.bind(null, dependencies),
  });
}
