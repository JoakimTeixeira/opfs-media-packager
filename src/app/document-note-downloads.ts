import {
  beginDocumentResource,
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
  documentContentKey,
  rememberDocumentContent,
  reuseDocumentContent,
  savedDocumentContent,
} from "./document-content-identity.ts";
import type { DocumentBatchContext } from "./document-types.ts";
import type { DocumentResourceDownloadDependencies } from "./document-resource-downloads.ts";
import {
  annotateMarkdownWithDownloadedArtifacts,
  cleanTopicMarkdown,
  type DownloadedArtifactAnnotation,
} from "../lib/materials/topic-markdown.ts";
import {
  canonicalDocumentUrlKey,
  prefixedDocumentFilename,
  type TopicMarkdownNote,
} from "../lib/materials/topic-assets.ts";
import { repairDoubleEncodedUtf8 } from "../lib/subtitles/subtitle-encoding.ts";
import { extraMaterialLabel } from "../lib/materials/extra-material.ts";

function recordSavedNote(
  url: string,
  lookup: ReturnType<typeof tryReuseDownloadedDocument> | null,
  filename: string,
  context: DocumentBatchContext,
  alreadyDownloaded = false,
): void {
  if (!url || !lookup) {
    return;
  }

  recordSavedDocument(
    url,
    "note",
    undefined,
    filename,
    lookup,
    context,
    alreadyDownloaded,
  );
}

export async function downloadDocumentNotes(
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
      settleDocumentResource(context, "reused", lookup.detail);

      continue;
    }

    const repairedNote = cleanTopicMarkdown(
      repairDoubleEncodedUtf8(note.markdown),
    );

    if (!repairedNote.trim()) {
      settleDocumentResource(context, "skipped");

      continue;
    }

    const contentKey = await documentContentKey("note", repairedNote);
    const savedContent = savedDocumentContent(context, contentKey);

    if (savedContent) {
      reuseDocumentContent(context, savedContent, "note", noteUrl);
      settleDocumentResource(context, "completed", "Content already saved");
      context.onStepDone?.();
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

      recordSavedNote(noteUrl, lookup, plannedName, context, true);

      context.onStepDone?.();
      rememberDocumentContent(context, contentKey, "note", plannedName);
      settleDocumentResource(context, "completed", "Already present on disk");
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
        rememberDocumentContent(context, contentKey, "note", savedName);

        recordSavedNote(noteUrl, lookup, savedName, context);
      },
      lookup
        ? () => recordFailedDocument(noteUrl, "note", lookup, context)
        : undefined,
    );
  }

  return counter.saved;
}
