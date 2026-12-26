import { afterEach, describe, expect, test, vi } from "vitest";
import {
  loadOpfsCheckpoint,
  openNextOpfsPart,
  sealCurrentOpfsPart,
  type OpfsPartWriterState,
} from "../../app/opfs-checkpoint.ts";
import {
  buildConcatManifest,
  validateResumeCheckpoint,
  type OpfsCheckpointPart,
} from "../../lib/downloads/large-file-remux.ts";
import {
  buildFfmpegRemuxArgs,
  buildInputArgs,
} from "../../app/remux-arguments.ts";
import { createRemuxEngine } from "../../app/remux-engine.ts";
import { createMemoryOpfsDirectory } from "../support/storage-and-download-harness.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function newWriterState(): OpfsPartWriterState {
  return {
    partIndex: 0,
    currentPartName: "",
    currentHandle: null,
    writable: null,
    currentPartSegments: 0,
    ioFailed: false,
  };
}

describe("OPFS checkpoint and FFmpeg remux contracts", () => {
  test("OPFS checkpoint writer and reader round-trip sealed parts while skipping empty parts", async () => {
    const { directory, files } = createMemoryOpfsDirectory();
    const sealedParts: OpfsCheckpointPart[] = [];
    const writerState = newWriterState();

    const firstWritable = await openNextOpfsPart(
      directory,
      5,
      sealedParts,
      writerState,
    );

    await firstWritable.write(new Uint8Array(188));
    await firstWritable.write(new Uint8Array(376));
    writerState.currentPartSegments = 2;

    const emptyWritable = await openNextOpfsPart(
      directory,
      5,
      sealedParts,
      writerState,
    );

    expect(emptyWritable).toBeDefined();
    writerState.currentPartSegments = 1;

    const thirdWritable = await openNextOpfsPart(
      directory,
      5,
      sealedParts,
      writerState,
    );

    await thirdWritable.write(new Uint8Array(256));
    writerState.currentPartSegments = 1;

    await sealCurrentOpfsPart(directory, 5, sealedParts, writerState);

    expect(files.has("part-000002.ts")).toBe(false);

    expect(sealedParts).toEqual([
      { name: "part-000001.ts", segments: 2, bytes: 564 },
      { name: "part-000003.ts", segments: 1, bytes: 256 },
    ]);

    const reloaded = await loadOpfsCheckpoint(directory, 5);

    expect(reloaded).not.toBeNull();
    expect(reloaded?.totalSegments).toBe(5);
    expect(reloaded?.completedSegments).toBe(3);
    expect(reloaded?.parts).toEqual(sealedParts);

    const diskCheckpoint = JSON.parse(
      new TextDecoder().decode(files.get("checkpoint.json")),
    );

    const diskSizes = new Map(
      [...files.entries()]
        .filter(([name]) => /^part-\d{6}\.ts$/.test(name))
        .map(([name, bytes]) => [name, bytes.byteLength]),
    );

    expect(validateResumeCheckpoint(diskCheckpoint, 5, diskSizes)).toEqual(
      reloaded,
    );
  });

  test("OPFS checkpoint loader rejects byte mismatch, segment sum mismatch, or segment count drift and sweeps parts", async () => {
    const { directory, files } = createMemoryOpfsDirectory();
    const sealedParts: OpfsCheckpointPart[] = [];
    const writerState = newWriterState();

    const first = await openNextOpfsPart(
      directory,
      4,
      sealedParts,
      writerState,
    );

    await first.write(new Uint8Array(200));
    writerState.currentPartSegments = 2;

    const second = await openNextOpfsPart(
      directory,
      4,
      sealedParts,
      writerState,
    );

    await second.write(new Uint8Array(300));
    writerState.currentPartSegments = 1;
    await sealCurrentOpfsPart(directory, 4, sealedParts, writerState);

    const validSnapshot = new Map(files);

    // 1. Mismatched part byte size
    const truncated = createMemoryOpfsDirectory(validSnapshot);

    truncated.files.set("part-000001.ts", new Uint8Array(199));
    truncated.files.set("unrelated.txt", new Uint8Array([1, 2, 3]));

    await expect(
      loadOpfsCheckpoint(truncated.directory, 4),
    ).resolves.toBeNull();

    expect(truncated.files.has("checkpoint.json")).toBe(false);
    expect(truncated.files.has("part-000001.ts")).toBe(false);
    expect(truncated.files.has("part-000002.ts")).toBe(false);
    expect(truncated.files.has("unrelated.txt")).toBe(true);

    // 2. Segment sum mismatch inside checkpoint.json
    const badSum = createMemoryOpfsDirectory(validSnapshot);

    const parsed = JSON.parse(
      new TextDecoder().decode(badSum.files.get("checkpoint.json")),
    );

    badSum.files.set(
      "checkpoint.json",
      new TextEncoder().encode(
        JSON.stringify({ ...parsed, completedSegments: 4 }),
      ),
    );

    await expect(loadOpfsCheckpoint(badSum.directory, 4)).resolves.toBeNull();
    expect(badSum.files.size).toBe(0);

    // 3. totalSegments drift
    const drifted = createMemoryOpfsDirectory(validSnapshot);

    await expect(loadOpfsCheckpoint(drifted.directory, 5)).resolves.toBeNull();
    expect(drifted.files.size).toBe(0);
  });

  test("OPFS checkpoint parts feed concat manifest, FFmpeg remux arguments, and remux engine consistently", async () => {
    const { directory } = createMemoryOpfsDirectory();
    const sealedParts: OpfsCheckpointPart[] = [];
    const writerState = newWriterState();

    const first = await openNextOpfsPart(
      directory,
      2,
      sealedParts,
      writerState,
    );

    await first.write(new Uint8Array(120));
    writerState.currentPartSegments = 1;

    const second = await openNextOpfsPart(
      directory,
      2,
      sealedParts,
      writerState,
    );

    await second.write(new Uint8Array(140));
    writerState.currentPartSegments = 1;
    await sealCurrentOpfsPart(directory, 2, sealedParts, writerState);

    const checkpoint = await loadOpfsCheckpoint(directory, 2);

    expect(checkpoint).not.toBeNull();

    const partPaths = (checkpoint?.parts ?? []).map(
      (part) => `/opfs/${part.name}`,
    );

    expect(buildConcatManifest(partPaths)).toBe(
      "file '/opfs/part-000001.ts'\nfile '/opfs/part-000002.ts'",
    );

    const inputSpec = buildInputArgs(partPaths, "segments.txt");

    expect(inputSpec).toEqual({
      args: [
        "-f",
        "concat",
        "-safe",
        "0",
        "-fflags",
        "+genpts",
        "-i",
        "segments.txt",
      ],
      needsConcat: true,
    });

    expect(buildInputArgs(["/opfs/segment.mp4"], "segments.txt")).toEqual({
      args: ["-i", "/opfs/segment.mp4"],
      needsConcat: false,
    });

    const writtenFiles = new Map<string, string>();
    const execCalls: string[][] = [];

    type RemuxFfmpeg = Parameters<
      ReturnType<typeof createRemuxEngine>["runFfmpegConcatRemux"]
    >[0]["ffmpeg"];

    const fakeFfmpeg = {
      on: vi.fn(),
      writeFile: vi.fn(async (name: string, data: Uint8Array) => {
        writtenFiles.set(name, new TextDecoder().decode(data));
      }),
      exec: vi.fn(async (args: string[]) => {
        execCalls.push(args);

        return 0;
      }),
    } as unknown as RemuxFfmpeg;

    const engine = createRemuxEngine({
      setStatus: vi.fn(),
      createFfmpeg: async () => fakeFfmpeg,
    });

    await engine.runFfmpegConcatRemux({
      ffmpeg: fakeFfmpeg,
      partPaths,
      outputPath: "/opfs/output.mp4",
      outputFormat: "mp4",
      embeddedSubtitle: null,
      signal: new AbortController().signal,
    });

    expect(writtenFiles.get("segments.txt")).toBe(
      "file '/opfs/part-000001.ts'\nfile '/opfs/part-000002.ts'",
    );

    expect(execCalls[0]).toEqual(
      buildFfmpegRemuxArgs("/opfs/output.mp4", "mp4", null, inputSpec.args, []),
    );

    expect(execCalls[0]).toContain("-movflags");
    expect(execCalls[0]).toContain("+faststart");

    await engine.runFfmpegConcatRemux({
      ffmpeg: fakeFfmpeg,
      partPaths,
      outputPath: "/opfs/output.mkv",
      outputFormat: "mkv",
      embeddedSubtitle: "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHi\n",
      signal: new AbortController().signal,
    });

    expect(writtenFiles.get("subtitle.vtt")).toContain("WEBVTT");
    expect(execCalls[1]).toContain("-c:s");
    expect(execCalls[1]).toContain("webvtt");
    expect(execCalls[1]).not.toContain("-movflags");
  });
});
