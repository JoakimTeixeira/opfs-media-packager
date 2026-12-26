import { vi } from "vitest";
import { createDownloadRequestHandlers } from "../../background/download-request-message-handlers.ts";
import { createMediaAuthorizationService } from "../../background/media-authorization.ts";
import { registerDownloadFilenameTargets } from "../../background/download-filename-registration.ts";

interface MemoryOpfsHandleResult {
  readonly directory: FileSystemDirectoryHandle;
  readonly files: Map<string, Uint8Array>;
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const totalBytes = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const combined = new Uint8Array(totalBytes);
  const cursor = { offset: 0 };

  for (const chunk of chunks) {
    combined.set(chunk, cursor.offset);
    cursor.offset += chunk.byteLength;
  }

  return combined;
}

async function normalizeChunk(data: unknown): Promise<Uint8Array> {
  if (data instanceof Uint8Array) {
    return new Uint8Array(data);
  }

  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }

  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }

  if (typeof data === "string") {
    return new TextEncoder().encode(data);
  }

  if (data instanceof Blob) {
    return new Uint8Array(await data.arrayBuffer());
  }

  throw new TypeError("Unsupported OPFS writable payload.");
}

export function createMemoryOpfsDirectory(
  initialFiles: ReadonlyMap<string, Uint8Array> = new Map(),
): MemoryOpfsHandleResult {
  const files = new Map<string, Uint8Array>(initialFiles);

  const directory = {
    async *keys() {
      yield* [...files.keys()];
    },
    async getFileHandle(name: string, options?: { readonly create?: boolean }) {
      if (!files.has(name)) {
        if (!options?.create) {
          throw new DOMException(`Missing OPFS file: ${name}`, "NotFoundError");
        }

        files.set(name, new Uint8Array());
      }

      return {
        name,
        async getFile() {
          const snapshot = files.get(name) ?? new Uint8Array();

          return {
            name,
            size: snapshot.byteLength,
            async text() {
              return new TextDecoder().decode(snapshot);
            },
            async arrayBuffer() {
              return snapshot.slice().buffer;
            },
            slice(start = 0, end = snapshot.byteLength) {
              return new Blob([snapshot.slice(start, end)]);
            },
          };
        },
        async createWritable() {
          const chunks: Uint8Array[] = [];
          const streamState = { closed: false, aborted: false };

          return {
            async write(data: unknown) {
              if (streamState.closed || streamState.aborted) {
                throw new Error("Writable stream is no longer open.");
              }

              chunks.push(await normalizeChunk(data));
            },
            async close() {
              if (streamState.closed || streamState.aborted) {
                return;
              }

              streamState.closed = true;
              files.set(name, concatBytes(chunks));
            },
            async abort() {
              streamState.aborted = true;
            },
          };
        },
      } as unknown as FileSystemFileHandle;
    },
    async removeEntry(name: string) {
      if (!files.delete(name)) {
        throw new DOMException(`Missing OPFS file: ${name}`, "NotFoundError");
      }
    },
  } as unknown as FileSystemDirectoryHandle;

  return { directory, files };
}

interface DownloadContractHarness {
  readonly extensionId: string;
  readonly extensionOrigin: string;
  readonly pendingDownloadTargets: Map<string, string>;
  readonly handlers: ReturnType<typeof createDownloadRequestHandlers>;
  readonly determiningListeners: Array<
    (
      item: { readonly url: string; readonly filename: string },
      suggest: (suggestion?: {
        readonly filename: string;
        readonly conflictAction?: string;
      }) => void,
    ) => void
  >;
  readonly changeListeners: Array<
    (delta: chrome.downloads.DownloadDelta) => void
  >;
  readonly dispatchMessage: <Response>(
    message: Record<string, unknown>,
  ) => Promise<Response>;
}

export function createDownloadContractHarness(options: {
  readonly downloadUrl?: string;
  readonly savedFilename?: string;
}): DownloadContractHarness {
  const extensionId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const extensionOrigin = `chrome-extension://${extensionId}/`;
  const pendingDownloadTargets = new Map<string, string>();
  const mediaAuth = createMediaAuthorizationService(910001);

  const determiningListeners: DownloadContractHarness["determiningListeners"] =
    [];

  const changeListeners: DownloadContractHarness["changeListeners"] = [];

  const handlers = createDownloadRequestHandlers({
    isAllowedDownloadTargetUrl: mediaAuth.isAllowedDownloadTargetUrl,
    isSafeDownloadTarget: mediaAuth.isSafeDownloadTarget,
    pendingDownloadTargets,
    extensionOrigin,
    authorizeDownloadMedia: mediaAuth.authorizeDownloadMedia,
    validTabId: (value): value is number =>
      typeof value === "number" && Number.isSafeInteger(value) && value > 0,
    fetchFromTrackPage: vi.fn(async () => ({
      ok: true,
      status: 200,
      body: "",
    })),
    errorMessage: (error, fallback = "") =>
      error instanceof Error ? error.message : fallback,
    handlePageMediaResult: () => false,
  });

  const dispatchMessage = <Response>(
    message: Record<string, unknown>,
  ): Promise<Response> =>
    new Promise((resolve) => {
      const handler = handlers[String(message.type)];

      if (!handler) {
        resolve(undefined as Response);

        return;
      }

      handler(
        message,
        { id: extensionId, url: `${extensionOrigin}src/index.html` },
        (response) => resolve(response as Response),
      );
    });

  const downloadMock = vi.fn(async (details: Record<string, unknown>) => {
    const activeUrl = String(details.url || options.downloadUrl || "");

    for (const listener of determiningListeners) {
      listener({ url: activeUrl, filename: "pending.mp4" }, vi.fn());
    }

    queueMicrotask(() => {
      for (const listener of changeListeners) {
        listener({
          id: 42,
          bytesReceived: { current: 512 },
          totalBytes: { current: 512 },
          state: { current: "complete", previous: "in_progress" },
        } as unknown as chrome.downloads.DownloadDelta);
      }
    });

    return 42;
  });

  vi.stubGlobal("chrome", {
    runtime: {
      id: extensionId,
      sendMessage: vi.fn((message: Record<string, unknown>) =>
        dispatchMessage(message),
      ),
    },
    downloads: {
      download: downloadMock,
      search: vi.fn(async () => [
        {
          id: 42,
          filename: options.savedFilename || "C:\\Downloads\\Track\\01.mp4",
          state: "complete",
          bytesReceived: 512,
          totalBytes: 512,
        },
      ]),
      cancel: vi.fn(async () => undefined),
      onDeterminingFilename: {
        addListener: (
          listener: DownloadContractHarness["determiningListeners"][number],
        ) => {
          determiningListeners.push(listener);
        },
      },
      onChanged: {
        addListener: (
          listener: DownloadContractHarness["changeListeners"][number],
        ) => {
          changeListeners.push(listener);
        },
        removeListener: (
          listener: DownloadContractHarness["changeListeners"][number],
        ) => {
          const foundIndex = changeListeners.indexOf(listener);

          if (foundIndex >= 0) {
            changeListeners.splice(foundIndex, 1);
          }
        },
      },
    },
  });

  registerDownloadFilenameTargets(pendingDownloadTargets);

  return {
    extensionId,
    extensionOrigin,
    pendingDownloadTargets,
    handlers,
    determiningListeners,
    changeListeners,
    dispatchMessage,
  };
}
