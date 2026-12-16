// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
});

test("track page renders a scan, updates selection and opens the download", async () => {
  const markup = readFileSync("src/track.html", "utf8");

  document.body.innerHTML = markup
    .slice(markup.indexOf("<body>") + 6, markup.indexOf("</body>"))
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gu, "");

  history.replaceState(null, "", "/track.html?scan=example");

  const scan = {
    title: "Course",
    status: "ready",
    nextTopicIndex: 2,
    topics: { length: 2 },
    discovered: [
      {
        topicIndex: 0,
        title: "Introduction",
        url: "https://media.example/first.mp4",
        folderPath: ["Course"],
        qualityOptions: [],
      },
      {
        topicIndex: 1,
        title: "Practice",
        url: "https://media.example/second.mp4",
        folderPath: ["Course"],
        qualityOptions: [],
      },
    ],
  };

  const sendMessage = vi.fn(async (message: { type: string }) =>
    message.type === "get-track-scan"
      ? { scan }
      : { ok: false, error: "Download unavailable" },
  );

  vi.stubGlobal("Option", function createOption(label: string, value: string) {
    const option = document.createElement("option");

    option.textContent = label;
    option.value = value;

    return option;
  });

  vi.stubGlobal("chrome", {
    runtime: { sendMessage },
    storage: { local: { get: async () => ({}), set: async () => {} } },
  });

  await import("../../track.ts");
  expect(document.querySelector("#title")?.textContent).toBe("Course");
  expect(document.querySelectorAll(".topic-select")).toHaveLength(2);
  document.querySelector<HTMLButtonElement>("#deselect-all")?.click();

  expect(
    [...document.querySelectorAll<HTMLInputElement>(".topic-select")].every(
      (input) => !input.checked,
    ),
  ).toBe(true);

  document.querySelector<HTMLButtonElement>("#select-all")?.click();
  document.querySelector<HTMLButtonElement>("#download-all")?.click();

  await vi.waitFor(() =>
    expect(document.querySelector("#summary")?.textContent).toBe(
      "Download unavailable",
    ),
  );

  expect(sendMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "open-track-download",
      scanId: "example",
      selectedTopicIndices: [0, 1],
    }),
  );
});
