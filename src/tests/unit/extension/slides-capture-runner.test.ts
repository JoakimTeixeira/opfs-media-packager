import { runHeadlessSlidesCapture } from "../../../background/slides-capture.ts";
import { expect, test } from "vitest";

test("should signal a missing page helper so the frame service can retry", async () => {
  await expect(runHeadlessSlidesCapture()).resolves.toBeNull();
});
