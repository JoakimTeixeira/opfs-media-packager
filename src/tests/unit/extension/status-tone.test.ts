import { describe, expect, it } from "vitest";
import { inferStatusTone } from "../../../app/status-tone.ts";

describe("inferStatusTone", () => {
  it("classifies errors, warnings, success, active, and neutral messages", () => {
    expect(inferStatusTone("Track download finished with errors")).toBe(
      "error",
    );

    expect(inferStatusTone("Could not analyze manifest")).toBe("error");

    expect(inferStatusTone("Track download paused: access denied")).toBe(
      "error",
    );

    expect(inferStatusTone("Track download cancelled")).toBe("warning");

    expect(inferStatusTone("Track download paused — rate limit reached")).toBe(
      "warning",
    );

    expect(inferStatusTone("Video finished; subtitle unavailable")).toBe(
      "warning",
    );

    expect(inferStatusTone("Track download finished")).toBe("success");
    expect(inferStatusTone("Download subfolder saved")).toBe("success");
    expect(inferStatusTone("Manifest link copied")).toBe("success");
    expect(inferStatusTone("Fetching source segments…")).toBe("info");

    expect(inferStatusTone("Paste an M3U8 URL, then analyze it.")).toBe(
      "neutral",
    );

    expect(inferStatusTone("")).toBe("neutral");
  });
});
