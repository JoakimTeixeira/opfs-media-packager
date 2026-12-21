import { test } from "vitest";
import assert from "node:assert/strict";
import {
  COMMON_IMAGE_EXTENSIONS,
  buildExistingDownloadIndex,
  buildExistingDownloadMap,
  existingDownloadQueryTerms,
  findExistingFilenameByExtensions,
  findInProgressDownload,
  hasExistingDownload,
  normalizeDownloadPath,
  settleExistingDownloadIndex,
  settleExistingDownloadMap,
} from "../../../../lib/downloads/existing-downloads.ts";

test("should normalize Windows and POSIX download paths consistently", () => {
  assert.equal(
    normalizeDownloadPath(
      "  C:\\Users\\Alice\\Downloads\\Courses//Lesson\\Video.MP4 ",
    ),
    "c:/users/alice/downloads/courses/lesson/video.mp4",
  );

  assert.equal(
    normalizeDownloadPath("./HLS Videos/1.1 Intro.mp4/"),
    "hls videos/1.1 intro.mp4",
  );

  assert.equal(normalizeDownloadPath("///"), "");
});

test("should index only complete, existing, non-empty downloads", () => {
  const index = buildExistingDownloadIndex([
    {
      filename: "C:\\Users\\Bob\\Downloads\\HLS Videos\\Course\\1.1 Intro.mp4",
      state: "complete",
      exists: true,
      fileSize: 1024,
    },
    {
      filename: "/home/bob/Downloads/HLS Videos/Course/1.2 Notes.md",
      exists: true,
    },
    {
      filename:
        "C:\\Users\\Bob\\Downloads\\HLS Videos\\Course\\1.3 Deleted.mp4",
      state: "complete",
      exists: false,
      fileSize: 2048,
    },
    {
      filename: "C:\\Users\\Bob\\Downloads\\HLS Videos\\Course\\1.4 Broken.mp4",
      state: "interrupted",
      exists: true,
      fileSize: 2048,
    },
    {
      filename: "C:\\Users\\Bob\\Downloads\\HLS Videos\\Course\\1.5 Empty.mp4",
      state: "complete",
      exists: true,
      fileSize: 0,
    },
    {
      filename: "///",
      state: "complete",
      exists: true,
      fileSize: 10,
    },
    {
      state: "complete",
      exists: true,
    },
  ]);

  assert.equal(index.size, 2);

  assert.equal(
    hasExistingDownload(index, "HLS Videos/Course/1.1 Intro.mp4"),
    true,
  );

  assert.equal(
    hasExistingDownload(index, "HLS Videos/Course/1.2 notes.md"),
    true,
  );

  assert.equal(
    hasExistingDownload(index, "HLS Videos/Course/1.3 Deleted.mp4"),
    false,
  );

  assert.equal(
    hasExistingDownload(index, "HLS Videos/Course/1.4 Broken.mp4"),
    false,
  );

  assert.equal(
    hasExistingDownload(index, "HLS Videos/Course/1.5 Empty.mp4"),
    false,
  );
});

test("should match exact download relative paths without substring false positives", () => {
  const index = buildExistingDownloadIndex([
    {
      filename: "C:\\Downloads\\MyVideos\\Course\\1.1 Intro.mp4",
      state: "complete",
      exists: true,
      fileSize: 500,
    },
    {
      filename: "HLS Videos/Direct.mp4",
      state: "complete",
      exists: true,
      fileSize: 500,
    },
  ]);

  assert.equal(
    hasExistingDownload(index, "Videos/Course/1.1 Intro.mp4"),
    false,
  );

  assert.equal(
    hasExistingDownload(index, "MyVideos/Course/1.1 Intro.mp4"),
    true,
  );

  assert.equal(hasExistingDownload(index, "HLS Videos/Direct.mp4"), true);
  assert.equal(hasExistingDownload(index, ""), false);
  assert.equal(hasExistingDownload(new Set(), "HLS Videos/Direct.mp4"), false);
});

test("should resolve extensionless image materials against existing downloads", () => {
  const index = buildExistingDownloadIndex([
    {
      filename: "C:\\Downloads\\HLS Videos\\Sec 1\\1.1 - Diagram.webp",
      state: "complete",
      exists: true,
      fileSize: 2048,
    },
    {
      filename: "C:\\Downloads\\RootImage.png",
      state: "complete",
      exists: true,
      fileSize: 2048,
    },
  ]);

  assert.equal(
    findExistingFilenameByExtensions(
      index,
      "HLS Videos/Sec 1",
      (extension) => `1.1 - Diagram.${extension}`,
      COMMON_IMAGE_EXTENSIONS,
    ),
    "1.1 - Diagram.webp",
  );

  assert.equal(
    findExistingFilenameByExtensions(
      index,
      "",
      (extension) => `RootImage.${extension}`,
      COMMON_IMAGE_EXTENSIONS,
    ),
    "RootImage.png",
  );

  assert.equal(
    findExistingFilenameByExtensions(
      index,
      "HLS Videos/Sec 1",
      (extension) => `1.1 - Missing.${extension}`,
      COMMON_IMAGE_EXTENSIONS,
    ),
    null,
  );
});

test("should derive punctuation-free scoped query terms and track download ids", () => {
  assert.deepEqual(
    existingDownloadQueryTerms("HLS Videos", [
      "(Track) Materials #7 - Café",
      "1. Sample Section",
    ]),
    ["Materials", "Videos"],
  );

  assert.deepEqual(existingDownloadQueryTerms("Videos", ["Only Videos"]), [
    "Videos",
  ]);

  assert.deepEqual(existingDownloadQueryTerms("12", ["34"]), []);

  const map = buildExistingDownloadMap([
    {
      id: 7,
      filename: "C:\\Downloads\\HLS Videos\\Track\\1.1 Intro.mp4",
      state: "complete",
      exists: true,
      fileSize: 100,
    },
  ]);

  assert.equal(
    map.pathsById.get(7),
    "c:/downloads/hls videos/track/1.1 intro.mp4",
  );
});

test("should settle existing download index while shrinking and skip waits when relevant folder has no matches", async () => {
  const waitCalls: number[] = [];

  const emptyIndex = await settleExistingDownloadIndex({
    search: async () => [],
    wait: async (milliseconds) => {
      waitCalls.push(milliseconds);
    },
  });

  assert.equal(emptyIndex.size, 0);
  assert.equal(waitCalls.length, 0);

  const unrelatedIndex = await settleExistingDownloadIndex({
    search: async () => [
      {
        id: 1,
        filename: "C:\\Downloads\\Other Track\\1.1 Video.mp4",
        state: "complete",
        exists: true,
        fileSize: 500,
      },
    ],
    relevantFolder: "HLS Videos/Sample Track",
    wait: async (milliseconds) => {
      waitCalls.push(milliseconds);
    },
  });

  assert.equal(unrelatedIndex.size, 1);
  assert.equal(waitCalls.length, 0);

  const shrinkingSnapshots = [
    [
      {
        id: 10,
        filename: "C:\\Downloads\\HLS Videos\\Sample Track\\1.1 Video.mp4",
        state: "complete",
        exists: true,
        fileSize: 500,
      },
      {
        id: 11,
        filename: "C:\\Downloads\\HLS Videos\\Sample Track\\1.2 Notes.md",
        state: "complete",
        exists: true,
        fileSize: 200,
      },
    ],
    [
      {
        id: 11,
        filename: "C:\\Downloads\\HLS Videos\\Sample Track\\1.2 Notes.md",
        state: "complete",
        exists: true,
        fileSize: 200,
      },
    ],
    [],
  ];

  const pollState = { index: 0 };

  const settledMap = await settleExistingDownloadMap({
    search: async () => {
      const result =
        shrinkingSnapshots[
          Math.min(pollState.index, shrinkingSnapshots.length - 1)
        ];

      pollState.index += 1;

      return result;
    },
    relevantFolder: "HLS Videos/Sample Track",
    wait: async (milliseconds) => {
      waitCalls.push(milliseconds);
    },
  });

  assert.equal(settledMap.paths.size, 0);
  assert.equal(waitCalls.length, 2);

  assert.ok(waitCalls[0] >= 10000);
  assert.ok(waitCalls[1] >= 1000);
});

test("should wait for the browser to report deleted downloads before indexing", async () => {
  const actions: string[] = [];

  const state = {
    searchCount: 0,
    notifyExistenceChange: (): void => {},
  };

  const staleDownloads = [
    {
      id: 21,
      filename: "C:\\Downloads\\HLS Videos\\Sample Track\\1.2 Topic.md",
      state: "complete",
      exists: true,
      fileSize: 200,
    },
    {
      id: 22,
      filename: "C:\\Downloads\\HLS Videos\\Sample Track\\1.2 Video.mp4",
      state: "complete",
      exists: true,
      fileSize: 500,
    },
  ];

  const settledMap = await settleExistingDownloadMap({
    search: async () => {
      state.searchCount += 1;
      actions.push(`search-${state.searchCount}`);

      state.notifyExistenceChange();

      return state.searchCount < 3 ? staleDownloads : staleDownloads.slice(1);
    },
    relevantFolder: "HLS Videos/Sample Track",
    wait: async (milliseconds) => {
      actions.push(`wait-${milliseconds}`);
    },
    waitForExistenceUpdate: async (downloadIds) => {
      actions.push("listen-for-existence-update");
      assert.deepEqual(downloadIds, [21, 22]);

      await new Promise<void>((resolve) => {
        state.notifyExistenceChange = resolve;
      });
    },
  });

  assert.deepEqual(actions, [
    "search-1",
    "wait-10100",
    "listen-for-existence-update",
    "search-2",
    "search-3",
  ]);

  assert.equal(settledMap.paths.size, 1);
  assert.equal(settledMap.pathsById.has(21), false);
  assert.equal(settledMap.pathsById.has(22), true);
});

test("should find an active in-progress Chrome download matching the target path", () => {
  const candidates = [
    { id: 1, filename: "C:\\Downloads\\HLS\\1.1 Done.mp4", state: "complete" },
    {
      id: 2,
      filename: "C:\\Downloads\\HLS\\1.2 Fail.mp4",
      state: "interrupted",
    },
    { filename: "C:\\Downloads\\HLS\\1.3 NoId.mp4", state: "in_progress" },
    {
      id: 3,
      filename: "C:\\Downloads\\HLS\\1.4 Big.mp4",
      state: "in_progress",
    },
  ];

  assert.equal(findInProgressDownload(candidates, "HLS/1.4 Big.mp4")?.id, 3);

  assert.equal(
    findInProgressDownload(candidates, "c:/downloads/hls/1.4 big.mp4")?.id,
    3,
  );

  assert.equal(findInProgressDownload(candidates, "HLS/1.1 Done.mp4"), null);
  assert.equal(findInProgressDownload(candidates, "HLS/1.2 Fail.mp4"), null);
  assert.equal(findInProgressDownload(candidates, ""), null);
});
