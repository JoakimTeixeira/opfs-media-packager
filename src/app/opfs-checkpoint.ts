import {
  validateResumeCheckpoint,
  type OpfsCheckpointPart,
  type OpfsResumeCheckpoint,
} from "../lib/downloads/large-file-remux.ts";

const OPFS_CHECKPOINT_FILE = "checkpoint.json";
const OPFS_PART_FILE_INDEX_WIDTH = 6;

export interface OpfsPartWriterState {
  partIndex: number;
  currentPartName: string;
  currentHandle: FileSystemFileHandle | null;
  writable: FileSystemWritableFileStream | null;
  currentPartSegments: number;
  ioFailed: boolean;
}

async function saveOpfsCheckpoint(
  directory: FileSystemDirectoryHandle,
  checkpoint: OpfsResumeCheckpoint,
): Promise<void> {
  const handle = await directory.getFileHandle(OPFS_CHECKPOINT_FILE, {
    create: true,
  });

  const writable = await handle.createWritable();

  await writable.write(JSON.stringify(checkpoint));
  await writable.close();
}

async function resetOpfsPartsDirectory(
  directory: FileSystemDirectoryHandle,
): Promise<void> {
  const toRemove: string[] = [];

  for await (const name of directory.keys()) {
    if (name === OPFS_CHECKPOINT_FILE || /^part-\d+\.ts$/i.test(name)) {
      toRemove.push(name);
    }
  }

  for (const name of toRemove) {
    await directory.removeEntry(name).catch(() => {});
  }
}

export async function loadOpfsCheckpoint(
  directory: FileSystemDirectoryHandle,
  totalSegments: number,
): Promise<OpfsResumeCheckpoint | null> {
  try {
    const existingSizes = new Map<string, number>();

    for await (const name of directory.keys()) {
      if (!/^part-\d{6}\.ts$/.test(name)) {
        continue;
      }

      const handle = await directory.getFileHandle(name);
      const file = await handle.getFile();

      existingSizes.set(name, file.size);
    }

    const checkpointHandle =
      await directory.getFileHandle(OPFS_CHECKPOINT_FILE);

    const checkpointFile = await checkpointHandle.getFile();
    const checkpointText = await checkpointFile.text();
    const parsed = JSON.parse(checkpointText);

    const validated = validateResumeCheckpoint(
      parsed,
      totalSegments,
      existingSizes,
    );

    if (validated) {
      return validated;
    }
  } catch {
    // Missing or unreadable checkpoint starts cleanly from segment 1.
  }

  await resetOpfsPartsDirectory(directory);

  return null;
}

export async function sealCurrentOpfsPart(
  directory: FileSystemDirectoryHandle,
  totalSegments: number,
  sealedParts: OpfsCheckpointPart[],
  writerState: OpfsPartWriterState,
): Promise<void> {
  const writable = writerState.writable;

  if (!writable) {
    return;
  }

  writerState.writable = null;
  await writable.close();

  const handle = writerState.currentHandle;
  const partName = writerState.currentPartName;
  const segmentCount = writerState.currentPartSegments;

  writerState.currentHandle = null;
  writerState.currentPartName = "";
  writerState.currentPartSegments = 0;

  if (!handle || !partName || segmentCount <= 0) {
    return;
  }

  const file = await handle.getFile();

  if (!file.size) {
    await directory.removeEntry(partName).catch(() => {});

    return;
  }

  sealedParts.push(
    Object.freeze({
      name: partName,
      segments: segmentCount,
      bytes: file.size,
    }),
  );

  const completedSegments = sealedParts.reduce(
    (sum, part) => sum + part.segments,
    0,
  );

  await saveOpfsCheckpoint(directory, {
    totalSegments,
    completedSegments,
    updatedAt: Date.now(),
    parts: sealedParts,
  });
}

export async function openNextOpfsPart(
  directory: FileSystemDirectoryHandle,
  totalSegments: number,
  sealedParts: OpfsCheckpointPart[],
  writerState: OpfsPartWriterState,
): Promise<FileSystemWritableFileStream> {
  await sealCurrentOpfsPart(directory, totalSegments, sealedParts, writerState);
  writerState.partIndex += 1;
  const partName = `part-${String(writerState.partIndex).padStart(OPFS_PART_FILE_INDEX_WIDTH, "0")}.ts`;
  const handle = await directory.getFileHandle(partName, { create: true });
  const writable = await handle.createWritable();

  writerState.currentPartName = partName;
  writerState.currentHandle = handle;
  writerState.writable = writable;
  writerState.currentPartSegments = 0;

  return writable;
}
