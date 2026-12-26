// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import {
  readBunnyPlayerInFrame,
  readRenderedBunnyPlayer,
} from "../../../background/api-track-bunny-player.ts";

const videoId = "12345678-1234-1234-1234-123456789abc";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("finds the matching player among unrelated Topic frames", async () => {
  const playerUrl = `https://player.mediadelivery.net/embed/123/${videoId}`;

  const fragment = document.createDocumentFragment();

  const container = document.createElement("div");

  container.innerHTML = `
    <iframe src="https://player.mediadelivery.net/embed/123/aaaaaaaa-1234-1234-1234-123456789abc"></iframe>
    <iframe src="${playerUrl}"></iframe>`;

  fragment.append(container);

  vi.spyOn(document, "querySelectorAll").mockReturnValue(
    fragment.querySelectorAll("iframe"),
  );

  await expect(readBunnyPlayerInFrame(videoId)).resolves.toBe(playerUrl);
});

test("stops waiting when the Topic has no matching player", async () => {
  vi.useFakeTimers();

  const result = readBunnyPlayerInFrame(videoId);

  await vi.advanceTimersByTimeAsync(3000);
  await expect(result).resolves.toBe("");
});

test("does not open a Topic frame on another origin", async () => {
  await expect(
    readRenderedBunnyPlayer("https://other.example/courses/track", videoId),
  ).resolves.toBe("");

  expect(document.querySelector("iframe")).toBeNull();
});
