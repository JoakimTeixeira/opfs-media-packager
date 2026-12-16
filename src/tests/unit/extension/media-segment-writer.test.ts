// @vitest-environment happy-dom
import { expect, test, vi, type Mock } from "vitest";
import type { MediaManifestAnalysis } from "../../../hls-parser.ts";
import { createMediaSegmentWriter } from "../../../app/media-segment-writer.ts";

const media: MediaManifestAnalysis = {
  type: "media",
  segments: [
    { uri: "https://media.example/first.ts", range: null, sequence: 10 },
    { uri: "https://media.example/second.ts", range: null, sequence: 11 },
  ],
  map: null,
  complete: true,
  totalDurationSeconds: 8,
};

test("should preserve media segment order while writing temporary FFmpeg parts", async () => {
  const writeFile = vi.fn(
    async (
      _filename: string,
      _contents: Uint8Array,
      _options: { readonly signal: AbortSignal },
    ) => true,
  );

  const updateResourceProgress = vi.fn();
  const progress = document.createElement("progress");

  const writer = createMediaSegmentWriter({
    progress,
    fetchSegment: vi.fn(async () => new Uint8Array()),
    fetchOrderedSegmentGroups: async (
      _media,
      _parallel,
      _signal,
      consumeGroup,
    ) => {
      await consumeGroup(
        media.segments,
        [new Uint8Array([1]), new Uint8Array([2])],
        0,
      );
    },
    writeSegmentsToOpfs: vi.fn(async () => []),
    updateResourceProgress,
  });

  await writer.writeMediaStreamToMemfs(
    { writeFile },
    "part",
    media,
    2,
    new AbortController().signal,
    true,
  );

  expect(writeFile.mock.calls.map(([filename]) => filename)).toEqual([
    "part-000001.ts",
    "part-000002.ts",
  ]);

  expect(progress.value).toBe(2);
  expect(updateResourceProgress).toHaveBeenLastCalledWith(2, 2);
});

test("should use the checkpoint writer for ordinary OPFS video parts", async () => {
  const directory = {} as FileSystemDirectoryHandle;
  const writeSegmentsToOpfs = vi.fn(async () => ["part-000001.ts"]);

  const writer = createMediaSegmentWriter({
    progress: document.createElement("progress"),
    fetchSegment: vi.fn(async () => new Uint8Array()),
    fetchOrderedSegmentGroups: vi.fn(async () => undefined),
    writeSegmentsToOpfs,
    updateResourceProgress: vi.fn(),
  });

  await expect(
    writer.writeMediaStreamToOpfs(
      directory,
      "part",
      media,
      3,
      new AbortController().signal,
      true,
    ),
  ).resolves.toEqual(["part-000001.ts"]);

  expect(writeSegmentsToOpfs).toHaveBeenCalledWith(
    directory,
    media,
    3,
    expect.any(AbortSignal),
  );
});

test("should split fragmented MP4 parts at discontinuities and repeat the initialization data", async () => {
  const fragmented: MediaManifestAnalysis = {
    ...media,
    map: { uri: "https://media.example/init.mp4", range: null },
    segments: [
      media.segments[0],
      { ...media.segments[1], discontinuity: true },
    ],
  };

  const writes: { name: string; bytes: number[] }[] = [];

  const writer = createMediaSegmentWriter({
    progress: document.createElement("progress"),
    fetchSegment: vi.fn(async () => new Uint8Array([9])),
    fetchOrderedSegmentGroups: async (
      manifest,
      _parallel,
      _signal,
      consume,
    ) => {
      await consume(
        manifest.segments,
        [new Uint8Array([1]), new Uint8Array([2])],
        0,
      );
    },
    writeSegmentsToOpfs: vi.fn(async () => []),
    updateResourceProgress: vi.fn(),
  });

  const result = await writer.writeMediaStreamToMemfs(
    {
      writeFile: async (name, bytes) => {
        writes.push({ name, bytes: Array.from(bytes) });

        return true;
      },
    },
    "part",
    fragmented,
    2,
    new AbortController().signal,
    true,
  );

  expect(result).toEqual(["part-000000.mp4", "part-000001.mp4"]);

  expect(writes.map((entry) => entry.bytes)).toEqual([
    [9, 1],
    [9, 2],
  ]);
});

test("should close each OPFS part after a discontinuity", async () => {
  const parts: {
    name: string;
    write: Mock;
    close: Mock;
  }[] = [];

  const directory = {
    getFileHandle: async (name: string) => {
      const writable = {
        name,
        write: vi.fn(),
        close: vi.fn(),
        abort: vi.fn(async () => {}),
      };

      parts.push(writable);

      return { createWritable: async () => writable };
    },
  } as unknown as FileSystemDirectoryHandle;

  const writer = createMediaSegmentWriter({
    progress: document.createElement("progress"),
    fetchSegment: vi.fn(async () => new Uint8Array([9])),
    fetchOrderedSegmentGroups: async (
      manifest,
      _parallel,
      _signal,
      consume,
    ) => {
      await consume(
        manifest.segments,
        [new Uint8Array([1]), new Uint8Array([2])],
        0,
      );
    },
    writeSegmentsToOpfs: vi.fn(async () => []),
    updateResourceProgress: vi.fn(),
  });

  const result = await writer.writeMediaStreamToOpfs(
    directory,
    "part",
    {
      ...media,
      map: { uri: "https://media.example/init.mp4", range: null },
      segments: [
        media.segments[0],
        { ...media.segments[1], discontinuity: true },
      ],
    },
    2,
    new AbortController().signal,
    false,
  );

  expect(result).toEqual(["part-000000.mp4", "part-000001.mp4"]);
  expect(parts.map((part) => part.close.mock.calls.length)).toEqual([1, 1]);

  expect(
    parts.map((part) =>
      part.write.mock.calls.map(([bytes]) => Array.from(bytes)),
    ),
  ).toEqual([
    [[9], [1]],
    [[9], [2]],
  ]);
});

test("should abort the current OPFS writer when fetching a segment fails", async () => {
  const abort = vi.fn(async () => {});

  const directory = {
    getFileHandle: async () => ({
      createWritable: async () => ({ abort, write: vi.fn(), close: vi.fn() }),
    }),
  } as unknown as FileSystemDirectoryHandle;

  const writer = createMediaSegmentWriter({
    progress: document.createElement("progress"),
    fetchSegment: vi.fn(async () => new Uint8Array()),
    fetchOrderedSegmentGroups: vi.fn(async () => {
      throw new Error("Segment failed");
    }),
    writeSegmentsToOpfs: vi.fn(async () => []),
    updateResourceProgress: vi.fn(),
  });

  await expect(
    writer.writeMediaStreamToOpfs(
      directory,
      "audio",
      media,
      2,
      new AbortController().signal,
      true,
    ),
  ).rejects.toThrow("Segment failed");

  expect(abort).toHaveBeenCalledOnce();
});
