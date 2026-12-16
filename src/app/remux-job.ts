import type { FFmpeg } from "../../vendor/ffmpeg/classes.js";
import type { MediaManifestAnalysis } from "../hls-parser.ts";
import { canonicalResumeStreamKey } from "../lib/downloads/large-file-remux.ts";
import type { OutputFormat } from "../lib/downloads/download-preferences.ts";
import type { OpfsWorkspace } from "./opfs-workspace.ts";
import type {
  CreateAttachedFfmpeg,
  RunFfmpegConcatRemux,
} from "./remux-types.ts";

interface RemuxJobOptions {
  readonly media: MediaManifestAnalysis;
  readonly audioMedia?: MediaManifestAnalysis | null;
  readonly mediaManifestUrl: string;
  readonly parallel: number;
  readonly outputFormat: OutputFormat;
  readonly outputFilename: string;
  readonly embeddedSubtitle: string | null;
  readonly signal: AbortSignal;
}

interface RemuxJobDependencies {
  readonly setStatus: (message: string, details?: string) => void;
  readonly formatBytes: (byteCount: number) => string;
  readonly tryOpenOpfsWorkspace: (
    jobDirectory?: string,
  ) => Promise<OpfsWorkspace | null>;
  readonly cleanupOpfsDirectory: (
    root: FileSystemDirectoryHandle,
    directoryName: string,
  ) => Promise<void>;
  readonly setActiveOpfsJobDirectory: (directoryName: string | null) => void;
  readonly writeMediaStreamToOpfs: (
    directory: FileSystemDirectoryHandle,
    prefix: string,
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
    trackProgress: boolean,
  ) => Promise<string[]>;
  readonly writeMediaStreamToMemfs: (
    ffmpeg: FFmpeg,
    prefix: string,
    media: MediaManifestAnalysis,
    parallel: number,
    signal: AbortSignal,
    trackProgress: boolean,
  ) => Promise<string[]>;
  readonly createAttachedFfmpeg: CreateAttachedFfmpeg;
  readonly runFfmpegConcatRemux: RunFfmpegConcatRemux;
  readonly saveBrowserDownload: (
    contents: Blob | Uint8Array | string,
    outputName: string,
    type: string,
    signal?: AbortSignal,
  ) => Promise<string>;
}

export function createRemuxJobService({
  setStatus,
  formatBytes,
  tryOpenOpfsWorkspace,
  cleanupOpfsDirectory,
  setActiveOpfsJobDirectory,
  writeMediaStreamToOpfs,
  writeMediaStreamToMemfs,
  createAttachedFfmpeg,
  runFfmpegConcatRemux,
  saveBrowserDownload,
}: RemuxJobDependencies): {
  readonly remuxSegmentsAndSave: (options: RemuxJobOptions) => Promise<number>;
} {
  async function remuxSegmentsAndSave(
    options: RemuxJobOptions,
  ): Promise<number> {
    const resumeJobDirectory = canonicalResumeStreamKey(
      options.mediaManifestUrl,
      options.media.segments.length,
    );

    const workspace = await tryOpenOpfsWorkspace(resumeJobDirectory);

    if (workspace) {
      return remuxWithOpfsWorkspace(
        {
          setStatus,
          formatBytes,
          cleanupOpfsDirectory,
          setActiveOpfsJobDirectory,
          writeMediaStreamToOpfs,
          createAttachedFfmpeg,
          runFfmpegConcatRemux,
          saveBrowserDownload,
        },
        workspace,
        options,
      );
    }

    return remuxWithMemfsFallback(
      {
        writeMediaStreamToMemfs,
        createAttachedFfmpeg,
        runFfmpegConcatRemux,
        saveBrowserDownload,
      },
      options,
    );
  }

  return { remuxSegmentsAndSave };
}

type OpfsRemuxDependencies = Pick<
  RemuxJobDependencies,
  | "setStatus"
  | "formatBytes"
  | "cleanupOpfsDirectory"
  | "setActiveOpfsJobDirectory"
  | "writeMediaStreamToOpfs"
  | "createAttachedFfmpeg"
  | "runFfmpegConcatRemux"
  | "saveBrowserDownload"
>;

async function remuxWithOpfsWorkspace(
  {
    setStatus,
    formatBytes,
    cleanupOpfsDirectory,
    setActiveOpfsJobDirectory,
    writeMediaStreamToOpfs,
    createAttachedFfmpeg,
    runFfmpegConcatRemux,
    saveBrowserDownload,
  }: OpfsRemuxDependencies,
  workspace: OpfsWorkspace,
  options: RemuxJobOptions,
): Promise<number> {
  const {
    media,
    audioMedia = null,
    parallel,
    outputFormat,
    outputFilename,
    embeddedSubtitle,
    signal,
  } = options;

  const outputName = `output.${outputFormat}`;
  const mountPoint = "/opfs";
  const jobOutcome = { completed: false };

  setActiveOpfsJobDirectory(workspace.jobDir);

  try {
    const partNames = await writeMediaStreamToOpfs(
      workspace.directory,
      "part",
      media,
      parallel,
      signal,
      true,
    );

    const audioPartNames = audioMedia
      ? await writeMediaStreamToOpfs(
          workspace.directory,
          "audio-part",
          audioMedia,
          parallel,
          signal,
          false,
        )
      : [];

    await workspace.directory.removeEntry(outputName).catch(() => {});

    const { ffmpeg, stopFfmpeg } = await createAttachedFfmpeg(
      outputFormat,
      media.totalDurationSeconds,
      signal,
    );

    try {
      await ffmpeg.mountOpfs(
        {
          jobDir: workspace.jobDir,
          readOnlyFiles: [...partNames, ...audioPartNames],
          readWriteFiles: [outputName],
          mountPoint,
        },
        { signal },
      );

      const exitCode = await runFfmpegConcatRemux({
        ffmpeg,
        partPaths: partNames.map((name) => `${mountPoint}/${name}`),
        audioPartPaths: audioPartNames.map((name) => `${mountPoint}/${name}`),
        outputPath: `${mountPoint}/${outputName}`,
        outputFormat,
        embeddedSubtitle,
        signal,
      });

      await ffmpeg.unmountOpfs(mountPoint, { signal }).catch(() => {});

      if (exitCode !== 0) {
        throw new Error(
          `FFmpeg could not create this ${outputFormat.toUpperCase()} file (exit code ${exitCode}).`,
        );
      }

      ffmpeg.terminate();
    } finally {
      signal.removeEventListener("abort", stopFfmpeg);
      ffmpeg.terminate();
    }

    for (const partName of [...partNames, ...audioPartNames]) {
      await workspace.directory.removeEntry(partName).catch(() => {});
    }

    const outputHandle = await workspace.directory.getFileHandle(outputName);
    const outputFile = await outputHandle.getFile();

    if (!outputFile.size) {
      throw new Error(
        `FFmpeg produced an empty ${outputFormat.toUpperCase()} file.`,
      );
    }

    setStatus(
      `Saving ${outputFormat.toUpperCase()} to Downloads…`,
      `${formatBytes(outputFile.size)} ready — saving directly from local buffer…`,
    );

    await saveBrowserDownload(
      outputFile,
      outputFilename,
      outputFormat === "mkv" ? "video/x-matroska" : "video/mp4",
      signal,
    );

    jobOutcome.completed = true;

    return outputFile.size;
  } finally {
    setActiveOpfsJobDirectory(null);

    if (jobOutcome.completed) {
      await cleanupOpfsDirectory(workspace.root, workspace.jobDir);
    }

    if (!jobOutcome.completed) {
      await workspace.directory.removeEntry(outputName).catch(() => {});
    }
  }
}

type MemfsRemuxDependencies = Pick<
  RemuxJobDependencies,
  | "writeMediaStreamToMemfs"
  | "createAttachedFfmpeg"
  | "runFfmpegConcatRemux"
  | "saveBrowserDownload"
>;

async function remuxWithMemfsFallback(
  {
    writeMediaStreamToMemfs,
    createAttachedFfmpeg,
    runFfmpegConcatRemux,
    saveBrowserDownload,
  }: MemfsRemuxDependencies,
  options: RemuxJobOptions,
): Promise<number> {
  const {
    media,
    audioMedia = null,
    parallel,
    outputFormat,
    outputFilename,
    embeddedSubtitle,
    signal,
  } = options;

  const { ffmpeg, stopFfmpeg } = await createAttachedFfmpeg(
    outputFormat,
    media.totalDurationSeconds,
    signal,
  );

  try {
    const partPaths = await writeMediaStreamToMemfs(
      ffmpeg,
      "segment",
      media,
      parallel,
      signal,
      true,
    );

    const audioPartPaths = audioMedia
      ? await writeMediaStreamToMemfs(
          ffmpeg,
          "audio-segment",
          audioMedia,
          parallel,
          signal,
          false,
        )
      : [];

    const outputPath = `output.${outputFormat}`;

    const exitCode = await runFfmpegConcatRemux({
      ffmpeg,
      partPaths,
      audioPartPaths,
      outputPath,
      outputFormat,
      embeddedSubtitle,
      signal,
    });

    for (const partPath of [
      ...partPaths,
      ...audioPartPaths,
      "segments.txt",
      "audio-segments.txt",
    ]) {
      await ffmpeg.deleteFile(partPath, { signal }).catch(() => {});
    }

    if (exitCode !== 0) {
      throw new Error(
        `FFmpeg could not create this ${outputFormat.toUpperCase()} file (exit code ${exitCode}).`,
      );
    }

    const output = await ffmpeg.takeFile(outputPath, { signal });

    if (!(output instanceof Uint8Array) || !output.byteLength) {
      throw new Error(
        `FFmpeg produced an empty ${outputFormat.toUpperCase()} file.`,
      );
    }

    ffmpeg.terminate();

    await saveBrowserDownload(
      output,
      outputFilename,
      outputFormat === "mkv" ? "video/x-matroska" : "video/mp4",
      signal,
    );

    return output.byteLength;
  } finally {
    signal.removeEventListener("abort", stopFfmpeg);
    ffmpeg.terminate();
  }
}
