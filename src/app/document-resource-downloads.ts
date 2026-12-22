import { fetchDocumentFile } from "./document-fetch.ts";
import {
  beginDocumentResource,
  fileAssetFallbackStem,
  recordFailedDocument,
  recordSavedDocument,
  resolveBatchFilename,
  resourceProgressReporter,
  runOptionalDocumentStep,
  settleDocumentResource,
  throwIfAborted,
  tryReuseDownloadedDocument,
} from "./document-batch-state.ts";
import {
  isExcalidrawSlidesUrl,
  type TopicFileAsset,
  type TopicLinkAsset,
} from "../lib/materials/topic-assets.ts";
import { resolvedFileAssetFormat } from "./document-format.ts";
import { downloadDocumentNotes } from "./document-note-downloads.ts";
import type { DocumentBatchContext } from "./document-types.ts";
import { type createDocumentExportService } from "./document-export.ts";
import {
  documentContentKey,
  rememberDocumentContent,
  reuseDocumentContent,
  savedDocumentContent,
} from "./document-content-identity.ts";

type DocumentExportService = ReturnType<typeof createDocumentExportService>;

export interface DocumentResourceDownloadDependencies {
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
      settleDocumentResource(context, "reused", lookup.detail);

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

      settleDocumentResource(context, "completed", "Already present on disk");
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
          resourceProgressReporter(context),
        );

        const { extension, mimeType } = resolvedFileAssetFormat(
          asset.kind,
          asset.filename,
          contentType,
        );

        const targetName = resolveBatchFilename({
          resolveName: resolvedBatchAssetName,
          context,
          rawName: asset.filename,
          extension,
          fallbackStem,
          sourceUrl: asset.sourceUrl,
          reserve: true,
        });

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
      settleDocumentResource(context, "reused", lookup.detail);

      continue;
    }

    const plannedName = resolveBatchFilename({
      resolveName: resolvedBatchAssetName,
      context,
      rawName: link.title,
      extension,
      fallbackStem,
      sourceUrl: link.sourceUrl,
      reserve: false,
    });

    if (link.kind !== "diagram" && isAlreadyDownloadedFile(plannedName)) {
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

      settleDocumentResource(context, "completed", "Already present on disk");
      context.onStepDone?.();
      continue;
    }

    counter.saved += await runOptionalDocumentStep(
      link.title || fallbackStem,
      context,
      async () => {
        const exported = await exportLinkPayload(
          link,
          context.signal,
          resourceProgressReporter(context),
        );

        throwIfAborted(context.signal);

        const contentKey =
          link.kind === "diagram"
            ? await documentContentKey("diagram", exported.contents)
            : null;

        const savedContent = contentKey
          ? savedDocumentContent(context, contentKey)
          : undefined;

        if (savedContent) {
          return reuseDocumentContent(
            context,
            savedContent,
            "diagram",
            link.url,
          );
        }

        const targetName = resolveBatchFilename({
          resolveName: resolvedBatchAssetName,
          context,
          rawName: link.title,
          extension: exported.extension,
          fallbackStem,
          sourceUrl: link.sourceUrl,
          reserve: true,
        });

        const alreadyPresent = isAlreadyDownloadedFile(targetName);

        const savedName = alreadyPresent
          ? targetName
          : await saveBrowserDownload(
              exported.contents,
              targetName,
              exported.mime,
            );

        if (contentKey) {
          rememberDocumentContent(context, contentKey, "diagram", savedName);
        }

        context.usedFilenames.add(savedName.toLowerCase());

        recordSavedDocument(
          link.url,
          link.kind,
          undefined,
          savedName,
          lookup,
          context,
          alreadyPresent,
        );

        return undefined;
      },
      () => recordFailedDocument(link.url, link.kind, lookup, context),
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
