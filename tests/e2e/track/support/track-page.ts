import { readFile } from "node:fs/promises";
import { resolve as resolvePath } from "node:path";
import { extensionPath } from "../../support/extension.ts";

export interface TrackOutlineTopic {
  readonly url: string;
  readonly fileTitle?: string;
  readonly folderPath: readonly string[];
}

export interface TrackOutlinePayload {
  readonly title: string;
  readonly items: readonly TrackOutlineTopic[];
}

export interface RecordedCourseMessage {
  readonly type?: string;
  readonly probeId?: string;
  readonly outline?: TrackOutlinePayload;
}

export type RuntimeMessageHandler = (
  message: Record<string, unknown>,
  sender: Record<string, unknown>,
  sendResponse: (response: Record<string, unknown>) => void,
) => void;

export interface MockChromeWindow {
  __recordMessage?: (message: unknown) => void;
  __childMessage?: (message: unknown) => void;
  __onMsg?: RuntimeMessageHandler | null;
  chrome?: {
    runtime: {
      sendMessage: (message: unknown) => Promise<{ ok: boolean }>;
      onMessage: {
        addListener: (listener: RuntimeMessageHandler) => void;
      };
    };
  };
}

export const contentScript = await readFile(
  resolvePath(extensionPath, "dist/content.js"),
  "utf8",
);
