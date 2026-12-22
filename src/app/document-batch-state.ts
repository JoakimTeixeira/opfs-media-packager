import { isAbortError } from "../download-display.ts";
import {
  isRetryableAssetError,
  MAX_ASSET_DOWNLOAD_RETRIES,
  retryTransientDownload,
} from "../lib/downloads/transient-retry.ts";
import {
  canonicalDocumentUrlKey,
  type TopicFileAsset,
} from "../lib/materials/topic-assets.ts";
import type {
  DocumentBatchContext,
  DownloadedDocumentRecord,
} from "./document-types.ts";
import type {
  TrackResourceKind,
  TrackResourceStatus,
} from "../lib/downloads/track-resources.ts";

const INITIAL_RESOURCE_PROGRESS_PERCENTAGE = 0;
const MAX_FAILURE_DETAIL_LENGTH = 240;
const FIRST_DOCUMENT_NAME_COLLISION_SUFFIX = 2;
const MAX_DOCUMENT_NAME_COLLISION_SUFFIX = 99;

export function beginDocumentResource(
  context: DocumentBatchContext,
  kind: TrackResourceKind,
  ordinal: number,
): void {
  context.activeResourceId = context.resourceIdFor(kind, ordinal);

  context.onResourceState(
    context.activeResourceId,
    "downloading",
    INITIAL_RESOURCE_PROGRESS_PERCENTAGE,
  );
}

export function settleDocumentResource(
  context: DocumentBatchContext,
  status: TrackResourceStatus,
  detail?: string,
): void {
  context.onResourceState(
    context.activeResourceId,
    status,
    status === "failed" ? 0 : 100,
    detail,
  );

  context.activeResourceId = null;
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException("Download cancelled", "AbortError");
  }
}

export function peekUniqueDocumentFilename(
  candidate: string,
  usedFilenames: ReadonlySet<string>,
): string {
  if (!usedFilenames.has(candidate.toLowerCase())) {
    return candidate;
  }

  const dotIndex = candidate.lastIndexOf(".");
  const stem = dotIndex > 0 ? candidate.slice(0, dotIndex) : candidate;
  const extension = dotIndex > 0 ? candidate.slice(dotIndex) : "";

  for (const suffix of Array.from(
    { length: MAX_DOCUMENT_NAME_COLLISION_SUFFIX },
    (_, offset) => offset + FIRST_DOCUMENT_NAME_COLLISION_SUFFIX,
  )) {
    const next = `${stem} (${suffix})${extension}`;

    if (!usedFilenames.has(next.toLowerCase())) {
      return next;
    }
  }

  return candidate;
}

export function uniqueDocumentFilename(
  candidate: string,
  usedFilenames: Set<string>,
): string {
  const chosen = peekUniqueDocumentFilename(candidate, usedFilenames);

  usedFilenames.add(chosen.toLowerCase());

  return chosen;
}

export function fileAssetFallbackStem(
  kind: TopicFileAsset["kind"],
  index: number,
): string {
  if (kind === "image") {
    return `Image ${index + 1}`;
  }

  if (kind === "pptx") {
    return index ? `Presentation ${index + 1}` : "Presentation";
  }

  if (kind === "xlsx" || kind === "csv") {
    return index ? `Spreadsheet ${index + 1}` : "Spreadsheet";
  }

  return index ? `Document ${index + 1}` : "Document";
}

export async function runOptionalDocumentStep(
  label: string,
  context: DocumentBatchContext,
  task: () => Promise<void | { readonly reused: string }>,
  onFailure?: () => void,
): Promise<number> {
  throwIfAborted(context.signal);
  const retries = { count: 0 };

  try {
    context.onResourceState(
      context.activeResourceId,
      "downloading",
      INITIAL_RESOURCE_PROGRESS_PERCENTAGE,
    );

    const result = await retryTransientDownload(task, {
      maxRetries: MAX_ASSET_DOWNLOAD_RETRIES,
      retryError: isRetryableAssetError,
      delayMs: context.retryDelayMs,
      signal: context.signal,
      onRetry: (retry) => {
        retries.count = retry;

        context.onResourceState(
          context.activeResourceId,
          "downloading",
          INITIAL_RESOURCE_PROGRESS_PERCENTAGE,
          `Retry ${retry} of ${MAX_ASSET_DOWNLOAD_RETRIES}`,
        );
      },
    });

    throwIfAborted(context.signal);

    settleDocumentResource(
      context,
      result ? "reused" : "completed",
      result?.reused,
    );

    context.onStepDone?.();

    return result ? 0 : 1;
  } catch (error) {
    if (isAbortError(error)) {
      settleDocumentResource(context, "pending");
      throw error;
    }

    const message = (
      error instanceof Error ? error.message : "Download failed."
    )
      .replace(/https?:\/\/\S+/gi, "[redacted URL]")
      .slice(0, MAX_FAILURE_DETAIL_LENGTH);

    settleDocumentResource(
      context,
      "failed",
      `Failed after ${retries.count} retries · ${message}`,
    );

    onFailure?.();
    context.warnings.push(label);
    context.onDocumentFailed?.(label);
    context.onStepDone?.();

    return 0;
  }
}

function relativeFolderLabel(
  savedFolderPath: readonly string[],
  currentFolderPath: readonly string[],
): string | undefined {
  if (savedFolderPath.join("/") === currentFolderPath.join("/")) {
    return undefined;
  }

  return savedFolderPath.join(" / ") || undefined;
}

function recordDocumentOutcome(
  context: DocumentBatchContext,
  keys: { readonly primaryKey: string; readonly fallbackKey: string },
  record: DownloadedDocumentRecord,
): void {
  context.downloadedDocumentsByKey.set(keys.primaryKey, record);

  if (keys.fallbackKey && keys.fallbackKey !== keys.primaryKey) {
    context.downloadedDocumentsByKey.set(keys.fallbackKey, record);
  }
}

export function recordSavedDocument(
  url: string,
  kind: DownloadedDocumentRecord["kind"],
  fallbackUrl: string | undefined,
  savedFilename: string,
  keys: { readonly primaryKey: string; readonly fallbackKey: string },
  context: DocumentBatchContext,
  alreadyDownloaded = false,
): void {
  recordDocumentOutcome(context, keys, {
    url,
    canonicalKey: keys.primaryKey,
    kind,
    filename: savedFilename,
    folderPath: [...context.currentFolderPath],
    status: "downloaded",
  });

  context.topicArtifacts.push({
    kind,
    url,
    ...(fallbackUrl ? { fallbackUrl } : {}),
    filename: savedFilename,
    ...(alreadyDownloaded ? { alreadyDownloaded: true } : {}),
  });
}

export function recordFailedDocument(
  url: string,
  kind: DownloadedDocumentRecord["kind"],
  keys: { readonly primaryKey: string; readonly fallbackKey: string },
  context: DocumentBatchContext,
): void {
  recordDocumentOutcome(context, keys, {
    url,
    canonicalKey: keys.primaryKey,
    kind,
    filename: "",
    folderPath: [...context.currentFolderPath],
    status: "failed",
  });
}

export function reusedResourceDetail(
  savedFolderPath: readonly string[],
  currentFolderPath: readonly string[],
  filename: string,
): string {
  const sharesRoot =
    savedFolderPath.length > 1 && savedFolderPath[0] === currentFolderPath[0];

  const displaySegments = sharesRoot
    ? savedFolderPath.slice(1)
    : savedFolderPath;

  const sameFolder =
    savedFolderPath.join("/") === currentFolderPath.join("/") ||
    !displaySegments.length;

  return sameFolder
    ? `Already saved as ${filename}`
    : `Already saved in ${displaySegments.join(" / ")} · ${filename}`;
}

export function tryReuseDownloadedDocument(
  url: string,
  kind: DownloadedDocumentRecord["kind"],
  fallbackUrl: string | undefined,
  context: DocumentBatchContext,
): {
  readonly primaryKey: string;
  readonly fallbackKey: string;
  readonly reused: boolean;
  readonly detail?: string;
} {
  const primaryKey = canonicalDocumentUrlKey(url, kind);

  const fallbackKey = fallbackUrl
    ? canonicalDocumentUrlKey(fallbackUrl, kind)
    : "";

  const existing =
    context.downloadedDocumentsByKey.get(primaryKey) ??
    (fallbackKey
      ? context.downloadedDocumentsByKey.get(fallbackKey)
      : undefined) ??
    null;

  if (existing?.status !== "downloaded") {
    return { primaryKey, fallbackKey, reused: false };
  }

  const folderLabel = relativeFolderLabel(
    existing.folderPath,
    context.currentFolderPath,
  );

  const detail = reusedResourceDetail(
    existing.folderPath,
    context.currentFolderPath,
    existing.filename,
  );

  context.topicArtifacts.push({
    kind,
    url,
    ...(fallbackUrl ? { fallbackUrl } : {}),
    filename: existing.filename,
    alreadyDownloaded: true,
    ...(folderLabel ? { folderLabel } : {}),
  });

  context.onStepDone?.();

  return { primaryKey, fallbackKey, reused: true, detail };
}

export function resourceProgressReporter(
  context: DocumentBatchContext,
): (percentage: number) => void {
  return (percentage: number) =>
    context.onResourceState(
      context.activeResourceId,
      "downloading",
      percentage,
    );
}

export function resolveBatchFilename(options: {
  readonly resolveName: (
    topicTitle: string,
    rawName: string,
    extension: string,
    fallbackStem: string,
    sourceUrl?: string,
    ordinalBySource?: ReadonlyMap<string, number>,
  ) => string;
  readonly context: DocumentBatchContext;
  readonly rawName: string;
  readonly extension: string;
  readonly fallbackStem: string;
  readonly sourceUrl?: string;
  readonly reserve: boolean;
}): string {
  const candidate = options.resolveName(
    options.context.topicTitle,
    options.rawName,
    options.extension,
    options.fallbackStem,
    options.sourceUrl,
    options.context.ordinalBySource,
  );

  return options.reserve
    ? uniqueDocumentFilename(candidate, options.context.usedFilenames)
    : peekUniqueDocumentFilename(candidate, options.context.usedFilenames);
}
