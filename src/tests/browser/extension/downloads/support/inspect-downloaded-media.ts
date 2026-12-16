import type { Page } from "@playwright/test";

export async function inspectDownloadedMedia(
  page: Page,
  bytes: Uint8Array,
  includeSubtitle = false,
) {
  return page.evaluate(
    async ({ data, inspectSubtitle }) => {
      const { FFmpeg } = (await import(
        chrome.runtime.getURL("vendor/ffmpeg/classes.js")
      )) as {
        FFmpeg: new () => {
          load(config: Record<string, string>): Promise<void>;
          writeFile(path: string, data: Uint8Array): Promise<void>;
          readFile(path: string): Promise<Uint8Array>;
          exec(args: string[]): Promise<number>;
          on(
            event: string,
            callback: (event: { message: string }) => void,
          ): void;
          terminate(): void;
        };
      };

      const ffmpeg = new FFmpeg();
      const messages: string[] = [];

      ffmpeg.on("log", ({ message }) => messages.push(message));

      try {
        await ffmpeg.load({
          classWorkerURL: chrome.runtime.getURL("vendor/ffmpeg/worker.js"),
          coreURL: chrome.runtime.getURL("vendor/ffmpeg/ffmpeg-core.js"),
          wasmURL: chrome.runtime.getURL("vendor/ffmpeg/ffmpeg-core.wasm"),
        });

        await ffmpeg.writeFile("downloaded-media", new Uint8Array(data));

        const videoExitCode = await ffmpeg.exec([
          "-i",
          "downloaded-media",
          "-map",
          "0:v:0",
          "-f",
          "null",
          "-",
        ]);

        const audioExitCode = await ffmpeg.exec([
          "-i",
          "downloaded-media",
          "-map",
          "0:a:0",
          "-f",
          "null",
          "-",
        ]);

        if (!inspectSubtitle) {
          return { video: videoExitCode, audio: audioExitCode };
        }

        const subtitleExitCode = await ffmpeg.exec([
          "-i",
          "downloaded-media",
          "-map",
          "0:s:0",
          "subtitle.vtt",
        ]);

        const text = new TextDecoder().decode(
          await ffmpeg.readFile("subtitle.vtt"),
        );

        return {
          video: videoExitCode,
          audio: audioExitCode,
          subtitle: subtitleExitCode,
          text,
          defaultSubtitle: messages.some((message) =>
            /Subtitle:.*\(default\)/.test(message),
          ),
        };
      } finally {
        ffmpeg.terminate();
      }
    },
    { data: [...bytes], inspectSubtitle: includeSubtitle },
  );
}
