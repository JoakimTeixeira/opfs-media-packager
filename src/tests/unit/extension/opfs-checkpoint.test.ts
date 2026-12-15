import { expect, test } from "vitest";
import { loadOpfsCheckpoint } from "../../../app/opfs-checkpoint.ts";

function createDirectoryHandle(
  files: Map<string, { size: number; text: string }>,
) {
  return {
    async *keys() {
      yield* files.keys();
    },
    async getFileHandle(name: string) {
      const file = files.get(name);

      if (!file) {
        throw new Error("File does not exist.");
      }

      return {
        async getFile() {
          return {
            size: file.size,
            async text() {
              return file.text;
            },
          };
        },
      } as FileSystemFileHandle;
    },
    async removeEntry(name: string) {
      files.delete(name);
    },
  } as FileSystemDirectoryHandle;
}

test("should resume from a checkpoint whose saved parts match the files", async () => {
  const savedCheckpoint = JSON.stringify({
    totalSegments: 3,
    completedSegments: 2,
    updatedAt: 123,
    parts: [{ name: "part-000001.ts", segments: 2, bytes: 6 }],
  });

  const files = new Map([
    [
      "checkpoint.json",
      { size: savedCheckpoint.length, text: savedCheckpoint },
    ],
    ["part-000001.ts", { size: 6, text: "" }],
  ]);

  await expect(
    loadOpfsCheckpoint(createDirectoryHandle(files), 3),
  ).resolves.toEqual({
    totalSegments: 3,
    completedSegments: 2,
    updatedAt: 123,
    parts: [{ name: "part-000001.ts", segments: 2, bytes: 6 }],
  });

  expect(files.has("part-000001.ts")).toBe(true);
});

test("should discard checkpoint parts when their saved sizes do not match", async () => {
  const invalidCheckpoint = JSON.stringify({
    totalSegments: 3,
    completedSegments: 2,
    updatedAt: 123,
    parts: [{ name: "part-000001.ts", segments: 2, bytes: 6 }],
  });

  const files = new Map([
    [
      "checkpoint.json",
      { size: invalidCheckpoint.length, text: invalidCheckpoint },
    ],
    ["part-000001.ts", { size: 5, text: "" }],
  ]);

  await expect(
    loadOpfsCheckpoint(createDirectoryHandle(files), 3),
  ).resolves.toBeNull();

  expect(files.size).toBe(0);
});
