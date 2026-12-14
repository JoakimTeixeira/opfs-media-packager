// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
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
