import { describe, expect, it, vi } from "vitest";
import { createRemuxJobService } from "../../../app/remux-job.ts";
import { parseHlsManifest } from "../../../hls-parser.ts";

type Dependencies = Parameters<typeof createRemuxJobService>[0];

function createServices(useWorkspace: boolean) {
  const ffmpeg = {
    mountOpfs: vi.fn(async () => {}),
    unmountOpfs: vi.fn(async () => {}),
    terminate: vi.fn(),
    deleteFile: vi.fn(async () => {}),
    takeFile: vi.fn(async () => new Uint8Array([1, 2, 3])),
  };

  const directory = {
    removeEntry: vi.fn(async () => {}),
    getFileHandle: vi.fn(async () => ({
      getFile: async () => new Blob(["abc"]),
    })),
  };

  const workspace = { root: {}, directory, jobDir: "job" };

  const dependencies: Dependencies = {
    setStatus: vi.fn(),
    formatBytes: (bytes) => `${bytes} bytes`,
    tryOpenOpfsWorkspace: async () =>
      useWorkspace
        ? (workspace as unknown as Awaited<
            ReturnType<Dependencies["tryOpenOpfsWorkspace"]>
          >)
        : null,
    cleanupOpfsDirectory: vi.fn(async () => {}),
    setActiveOpfsJobDirectory: vi.fn(),
    writeMediaStreamToOpfs: vi.fn(async () => ["part-1.ts"]),
    writeMediaStreamToMemfs: vi.fn(async () => ["segment-1.ts"]),
    createAttachedFfmpeg: async () => ({
      ffmpeg: ffmpeg as unknown as Awaited<
        ReturnType<Dependencies["createAttachedFfmpeg"]>
      >["ffmpeg"],
      stopFfmpeg: vi.fn(),
    }),
    runFfmpegConcatRemux: vi.fn(async () => 0),
    saveBrowserDownload: vi.fn(async (_contents, filename) => filename),
  };

  return { dependencies, ffmpeg, directory };
}

function createOptions() {
  const media = parseHlsManifest(
    "#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:5,\npart.ts\n#EXT-X-ENDLIST",
    "https://media.example/playlist.m3u8",
  );

  if (media.type !== "media") {
    throw new Error("Expected media manifest");
  }

  return {
    media,
    mediaManifestUrl: "https://media.example/playlist.m3u8",
    parallel: 2,
    outputFormat: "mp4" as const,
    outputFilename: "Video.mp4",
    embeddedSubtitle: null,
    signal: new AbortController().signal,
  };
}

describe("remux jobs", () => {
  it("saves from the local file system and cleans up the completed job", async () => {
    const { dependencies, ffmpeg, directory } = createServices(true);

    expect(
      await createRemuxJobService(dependencies).remuxSegmentsAndSave(
        createOptions(),
      ),
    ).toBe(3);

    expect(ffmpeg.mountOpfs).toHaveBeenCalledOnce();
    expect(ffmpeg.unmountOpfs).toHaveBeenCalledOnce();
    expect(directory.removeEntry).toHaveBeenCalledWith("part-1.ts");
    expect(dependencies.cleanupOpfsDirectory).toHaveBeenCalledOnce();

    expect(dependencies.setActiveOpfsJobDirectory).toHaveBeenLastCalledWith(
      null,
    );

    expect(dependencies.saveBrowserDownload).toHaveBeenCalledWith(
      expect.any(Blob),
      "Video.mp4",
      "video/mp4",
      expect.any(AbortSignal),
    );
  });

  it("uses memory when the local file system is unavailable", async () => {
    const { dependencies, ffmpeg } = createServices(false);

    expect(
      await createRemuxJobService(dependencies).remuxSegmentsAndSave({
        ...createOptions(),
        outputFormat: "mkv",
      }),
    ).toBe(3);

    expect(dependencies.writeMediaStreamToMemfs).toHaveBeenCalledOnce();

    expect(ffmpeg.deleteFile).toHaveBeenCalledWith(
      "segment-1.ts",
      expect.any(Object),
    );

    expect(dependencies.saveBrowserDownload).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      "Video.mp4",
      "video/x-matroska",
      expect.any(AbortSignal),
    );

    expect(ffmpeg.terminate).toHaveBeenCalled();
  });

  it("cleans up partial output after a failed remux", async () => {
    const { dependencies, directory, ffmpeg } = createServices(true);

    const service = createRemuxJobService({
      ...dependencies,
      runFfmpegConcatRemux: async () => 1,
    });

    await expect(service.remuxSegmentsAndSave(createOptions())).rejects.toThrow(
      "exit code 1",
    );

    expect(directory.removeEntry).toHaveBeenCalledWith("output.mp4");
    expect(dependencies.cleanupOpfsDirectory).not.toHaveBeenCalled();
    expect(ffmpeg.terminate).toHaveBeenCalled();
  });

  it("rejects empty output from the memory fallback", async () => {
    const { dependencies, ffmpeg } = createServices(false);

    ffmpeg.takeFile.mockResolvedValue(new Uint8Array());

    await expect(
      createRemuxJobService(dependencies).remuxSegmentsAndSave(createOptions()),
    ).rejects.toThrow("empty MP4");

    expect(dependencies.saveBrowserDownload).not.toHaveBeenCalled();
  });
});
