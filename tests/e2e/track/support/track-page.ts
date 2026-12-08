import type { ExternalValue } from "../../../../lib/security/external-values.ts";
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
  readonly topics: readonly TrackOutlineTopic[];
}

export interface RecordedTrackMessage {
  readonly type?: string;
  readonly probeId?: string;
  readonly outline?: TrackOutlinePayload;
}

export type RuntimeMessageHandler = (
  message: Record<string, ExternalValue>,
  sender: Record<string, ExternalValue>,
  sendResponse: (response: Record<string, ExternalValue>) => void,
) => void;

export interface MockChromeWindow {
  __recordMessage?: (message: ExternalValue) => void;
  __childMessage?: (message: ExternalValue) => void;
  __onMsg?: RuntimeMessageHandler | null;
  chrome?: {
    runtime: {
      sendMessage: (message: ExternalValue) => Promise<{ ok: boolean }>;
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
