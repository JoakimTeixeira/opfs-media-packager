import { trimTrailingCharacters } from "../shared/text-normalization.ts";

interface ExistingDownloadCandidate {
  readonly id?: number;
  readonly filename?: string;
  readonly state?: string;
  readonly exists?: boolean;
  readonly fileSize?: number;
}

interface ExistingDownloadMap {
  readonly paths: Set<string>;
  readonly pathsById: Map<number, string>;
}

export const COMMON_IMAGE_EXTENSIONS: readonly string[] = Object.freeze([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "svg",
  "avif",
]);

/**
 * Normalizes a Chrome download path or relative target path for case-insensitive
 * forward-slash matching across Windows and POSIX filesystems.
 */
export function normalizeDownloadPath(path: string): string {
  const normalizedPath = path
    .trim()
    .replaceAll("\\", "/")
    .replace(/\/+/g, "/")
    .replace(/^(?:\.?\/)+/, "");

  return trimTrailingCharacters(normalizedPath, "/").toLowerCase();
}

function longestSafeQueryToken(segment: string): string {
  const matches = segment.match(/[a-z0-9]{4,}/gi) ?? [];

  return matches.reduce(
    (best, current) => (current.length > best.length ? current : best),
    "",
  );
}

/**
 * Extracts up to two punctuation-free search tokens from the configured
 * downloads subfolder and track root folder so Chrome scopes download queries
 * to the active track instead of scanning thousands of unrelated downloads.
 */
export function existingDownloadQueryTerms(
  subfolder: string,
  folderPath?: readonly string[],
): string[] {
  const rootSubfolder = subfolder.trim().split(/[/\\]+/)[0] || "";
  const trackRoot = folderPath?.[0]?.trim() || "";
  const candidates = [trackRoot, rootSubfolder];
  const terms: string[] = [];

  for (const segment of candidates) {
    const token = longestSafeQueryToken(segment);

    if (!token) {
      continue;
    }

    if (
      terms.some((existing) => existing.toLowerCase() === token.toLowerCase())
    ) {
      continue;
    }

    terms.push(token);
  }

  return terms.slice(0, 2);
}

function isUsableExistingDownload(item: ExistingDownloadCandidate): boolean {
  if (!item.filename || item.exists !== true) {
    return false;
  }

  if (item.state !== undefined && item.state !== "complete") {
    return false;
  }

  return item.fileSize !== 0;
}

/**
 * Builds both a normalized path set and a download-id lookup map for completed
 * Chrome downloads whose files currently report `exists: true`.
 */
export function buildExistingDownloadMap(
  items: readonly ExistingDownloadCandidate[],
): ExistingDownloadMap {
  const paths = new Set<string>();
  const pathsById = new Map<number, string>();

  for (const item of items) {
    if (!isUsableExistingDownload(item)) {
      continue;
    }

    const normalized = normalizeDownloadPath(item.filename || "");

    if (!normalized) {
      continue;
    }

    paths.add(normalized);

    if (typeof item.id === "number") {
      pathsById.set(item.id, normalized);
    }
  }

  return { paths, pathsById };
}

/**
 * Builds an index of normalized full paths for completed Chrome downloads whose
 * files still exist on disk.
 */
export function buildExistingDownloadIndex(
  items: readonly ExistingDownloadCandidate[],
): Set<string> {
  return buildExistingDownloadMap(items).paths;
}

/**
 * Returns true when an already-downloaded file matches the exact relative
 * folder + filename target inside Chrome Downloads.
 */
export function hasExistingDownload(
  existingPaths: ReadonlySet<string>,
  relativePath: string,
): boolean {
  const normalizedTarget = normalizeDownloadPath(relativePath);

  if (!normalizedTarget || !existingPaths.size) {
    return false;
  }

  for (const entry of existingPaths) {
    if (entry === normalizedTarget || entry.endsWith(`/${normalizedTarget}`)) {
      return true;
    }
  }

  return false;
}

/**
 * Returns the active in-progress Chrome download matching the target relative
 * folder + filename, if one exists.
 */
export function findInProgressDownload(
  items: readonly ExistingDownloadCandidate[],
  relativePath: string,
): ExistingDownloadCandidate | null {
  const normalizedTarget = normalizeDownloadPath(relativePath);

  if (!normalizedTarget) {
    return null;
  }

  for (const item of items) {
    if (
      item.state !== "in_progress" ||
      typeof item.id !== "number" ||
      !item.filename
    ) {
      continue;
    }

    const normalizedFilename = normalizeDownloadPath(item.filename);

    if (
      normalizedFilename === normalizedTarget ||
      normalizedFilename.endsWith(`/${normalizedTarget}`)
    ) {
      return item;
    }
  }

  return null;
}

/**
 * Resolves an already-downloaded filename when the exact file extension is not
 * yet known until HTTP headers arrive (such as extensionless image assets).
 */
export function findExistingFilenameByExtensions(
  existingPaths: ReadonlySet<string>,
  folder: string,
  candidateBuilder: (extension: string) => string,
  extensions: readonly string[],
): string | null {
  const cleanFolder = normalizeDownloadPath(folder);

  for (const extension of extensions) {
    const candidate = candidateBuilder(extension);

    const relativeTarget = cleanFolder
      ? `${cleanFolder}/${candidate}`
      : candidate;

    if (hasExistingDownload(existingPaths, relativeTarget)) {
      return candidate;
    }
  }

  return null;
}

interface SettleExistingDownloadOptions {
  readonly search: () => Promise<readonly ExistingDownloadCandidate[]>;
  readonly wait: (milliseconds: number) => Promise<void>;
  readonly waitForExistenceUpdate?: (
    downloadIds: readonly number[],
    fallbackDelayMs: number,
  ) => Promise<void>;
  readonly relevantFolder?: string;
  readonly quick?: boolean;
}

// Chrome rechecks file existence at most once per ten seconds. A search
// triggers that check asynchronously and can still return the previous value.
const EXISTENCE_CHECK_INTERVAL_MS = 10100;
const EXISTENCE_EVENT_DELAY_MS = 1000;

function hasMatchingFolderEntry(
  paths: ReadonlySet<string>,
  normalizedFolder: string,
): boolean {
  for (const entry of paths) {
    if (
      entry.includes(`/${normalizedFolder}/`) ||
      entry.startsWith(`${normalizedFolder}/`)
    ) {
      return true;
    }
  }

  return false;
}

/** Refreshes matching history after Chrome's file-existence cache expires. */
export async function settleExistingDownloadMap(
  options: SettleExistingDownloadOptions,
): Promise<ExistingDownloadMap> {
  const snapshot = buildExistingDownloadMap(await options.search());
  const folder = normalizeDownloadPath(options.relevantFolder ?? "");

  if (options.quick || !snapshot.paths.size) {
    return snapshot;
  }

  if (folder && !hasMatchingFolderEntry(snapshot.paths, folder)) {
    return snapshot;
  }

  await options.wait(EXISTENCE_CHECK_INTERVAL_MS);

  const existenceUpdate = options.waitForExistenceUpdate?.(
    [...snapshot.pathsById.keys()],
    EXISTENCE_EVENT_DELAY_MS,
  );

  await options.search();

  if (!existenceUpdate) {
    await options.wait(EXISTENCE_EVENT_DELAY_MS);
  }

  await existenceUpdate;

  return buildExistingDownloadMap(await options.search());
}

/**
 * Convenience wrapper returning only the settled path set from
 * `settleExistingDownloadMap`.
 */
export async function settleExistingDownloadIndex(
  options: SettleExistingDownloadOptions,
): Promise<Set<string>> {
  const settledDownloads = await settleExistingDownloadMap(options);

  return settledDownloads.paths;
}
