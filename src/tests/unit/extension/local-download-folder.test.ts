import { describe, expect, it } from "vitest";
import {
  indexLocalDownloadFolder,
  type LocalDownloadFolder,
} from "../../../app/local-download-folder.ts";

describe("local download folder indexing", () => {
  it("indexes nonempty manually saved files inside the selected folder", async () => {
    const topic: LocalDownloadFolder = {
      kind: "directory",
      name: "3.10",
      async *values() {
        yield {
          kind: "file",
          name: "Notes.md",
          getFile: async () => new File(["notes"], "Notes.md"),
        };

        yield {
          kind: "file",
          name: "Empty.svg",
          getFile: async () => new File([], "Empty.svg"),
        };
      },
    };

    const root: LocalDownloadFolder = {
      kind: "directory",
      name: "HLS Videos",
      async *values() {
        yield topic;
      },
    };

    expect(await indexLocalDownloadFolder(root, "HLS Videos")).toEqual(
      new Set(["hls videos/3.10/notes.md"]),
    );
  });
});
