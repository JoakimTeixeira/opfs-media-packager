import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupOpfsDirectory,
  sweepStaleOpfsJobs,
  tryOpenOpfsWorkspace,
} from "../../app/opfs-workspace.ts";
import {
  OPFS_JOB_PREFIX,
  OPFS_RESUME_PREFIX,
} from "../../lib/downloads/large-file-remux.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("local file system workspaces", () => {
  it("probes a writable workspace and removes the probe file", async () => {
    const directory = {
      getFileHandle: vi.fn(async () => ({ createWritable: async () => ({}) })),
      removeEntry: vi.fn(async () => {}),
    };

    const root = { getDirectoryHandle: vi.fn(async () => directory) };

    vi.stubGlobal("navigator", { storage: { getDirectory: async () => root } });
    const workspace = await tryOpenOpfsWorkspace("resume-job");

    expect(workspace).toMatchObject({ root, directory, jobDir: "resume-job" });

    expect(root.getDirectoryHandle).toHaveBeenCalledWith("resume-job", {
      create: true,
    });

    expect(directory.removeEntry).toHaveBeenCalledWith("probe.tmp");
  });

  it("cleans up an unwritable workspace and falls back when storage fails", async () => {
    const root = {
      getDirectoryHandle: async () => ({ getFileHandle: async () => ({}) }),
      removeEntry: vi.fn(async () => {}),
    };

    vi.stubGlobal("navigator", { storage: { getDirectory: async () => root } });
    expect(await tryOpenOpfsWorkspace("job")).toBeNull();
    expect(root.removeEntry).toHaveBeenCalledWith("job", { recursive: true });

    vi.stubGlobal("navigator", {
      storage: {
        getDirectory: async () => {
          throw new Error("Unavailable");
        },
      },
    });

    expect(await tryOpenOpfsWorkspace()).toBeNull();
    await expect(sweepStaleOpfsJobs(null)).resolves.toBeUndefined();
  });

  it("retries cleanup after a busy file handle is released", async () => {
    vi.useFakeTimers();

    const removeEntry = vi
      .fn()
      .mockRejectedValueOnce(new Error("Busy"))
      .mockResolvedValueOnce(undefined);

    const root = { removeEntry } as unknown as FileSystemDirectoryHandle;
    const cleanup = cleanupOpfsDirectory(root, "job");

    await vi.runAllTimersAsync();
    await cleanup;
    expect(removeEntry).toHaveBeenCalledTimes(2);
  });

  it("removes stale jobs while preserving the active workspace", async () => {
    const active = `${OPFS_JOB_PREFIX}active`;
    const stale = `${OPFS_JOB_PREFIX}stale`;
    const resume = `${OPFS_RESUME_PREFIX}old`;

    const root = {
      async *keys() {
        yield active;
        yield stale;
        yield resume;
        yield "unrelated";
      },
      getDirectoryHandle: async () => ({
        getFileHandle: async () => ({
          getFile: async () => ({ text: async () => '{"updatedAt":1}' }),
        }),
      }),
      removeEntry: vi.fn(async () => {}),
    };

    vi.stubGlobal("navigator", { storage: { getDirectory: async () => root } });
    await sweepStaleOpfsJobs(active);
    expect(root.removeEntry).toHaveBeenCalledWith(stale, { recursive: true });
    expect(root.removeEntry).toHaveBeenCalledWith(resume, { recursive: true });

    expect(root.removeEntry).not.toHaveBeenCalledWith(
      active,
      expect.anything(),
    );
  });
});
