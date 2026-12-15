import type { ExternalValue } from "../lib/security/external-values.ts";
import {
  OPFS_JOB_PREFIX,
  OPFS_RESUME_PREFIX,
  expiredResumeJobNames,
  staleOpfsJobNames,
} from "../lib/downloads/large-file-remux.ts";

export interface OpfsWorkspace {
  readonly root: FileSystemDirectoryHandle;
  readonly jobDir: string;
  readonly directory: FileSystemDirectoryHandle;
}

const CHECKPOINT_FILE = "checkpoint.json";

export async function cleanupOpfsDirectory(
  root: FileSystemDirectoryHandle,
  dirName: string,
): Promise<void> {
  for (const delayMs of [0, 60, 180]) {
    if (delayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }

    try {
      await root.removeEntry(dirName, { recursive: true });

      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") {
        return;
      }
    }
  }
}

async function readResumeUpdatedAt(
  root: FileSystemDirectoryHandle,
  dirName: string,
): Promise<number> {
  try {
    const directory = await root.getDirectoryHandle(dirName);
    const handle = await directory.getFileHandle(CHECKPOINT_FILE);
    const file = await handle.getFile();
    const text = await file.text();
    const parsed = JSON.parse(text) as { updatedAt?: ExternalValue };

    return typeof parsed.updatedAt === "number" &&
      Number.isFinite(parsed.updatedAt)
      ? parsed.updatedAt
      : 0;
  } catch {
    return 0;
  }
}

export async function sweepStaleOpfsJobs(
  activeJobDir: string | null,
): Promise<void> {
  if (!navigator.storage?.getDirectory) {
    return;
  }

  try {
    const root = await navigator.storage.getDirectory();

    if (typeof root.keys !== "function") {
      return;
    }

    const names: string[] = [];

    for await (const name of root.keys()) {
      names.push(name);
    }

    for (const staleName of staleOpfsJobNames(names, activeJobDir)) {
      await cleanupOpfsDirectory(root, staleName);
    }

    const resumeEntries: { name: string; updatedAt: number }[] = [];

    for (const name of names) {
      if (!name.startsWith(OPFS_RESUME_PREFIX) || name === activeJobDir) {
        continue;
      }

      resumeEntries.push({
        name,
        updatedAt: await readResumeUpdatedAt(root, name),
      });
    }

    for (const expiredName of expiredResumeJobNames(
      resumeEntries,
      activeJobDir,
      Date.now(),
    )) {
      await cleanupOpfsDirectory(root, expiredName);
    }
  } catch {
    // Ignore storage cleanup failures when OPFS is unavailable.
  }
}

export async function tryOpenOpfsWorkspace(
  jobDirOverride?: string,
): Promise<OpfsWorkspace | null> {
  if (!navigator.storage?.getDirectory) {
    return null;
  }

  try {
    const root = await navigator.storage.getDirectory();
    const jobDir = jobDirOverride || `${OPFS_JOB_PREFIX}${crypto.randomUUID()}`;
    const directory = await root.getDirectoryHandle(jobDir, { create: true });

    const probeHandle = await directory.getFileHandle("probe.tmp", {
      create: true,
    });

    if (typeof probeHandle.createWritable !== "function") {
      await cleanupOpfsDirectory(root, jobDir);

      return null;
    }

    await directory.removeEntry("probe.tmp").catch(() => {});

    return Object.freeze({ root, jobDir, directory });
  } catch {
    return null;
  }
}
