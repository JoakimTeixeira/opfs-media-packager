// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDownloadPageControls } from "../../app/download-page-controls.ts";

function createControls() {
  const elements = {
    analyzeButton: document.createElement("button"),
    downloadButton: document.createElement("button"),
    cancelButton: document.createElement("button"),
    skipVideoButton: document.createElement("button"),
    saveDownloadSubfolderButton: document.createElement("button"),
    copyManifestButton: document.createElement("button"),
    manifestUrl: document.createElement("input"),
    qualitySelect: document.createElement("select"),
    concurrency: document.createElement("select"),
    container: document.createElement("select"),
    filename: document.createElement("input"),
    subtitleNote: document.createElement("p"),
  };

  elements.container.innerHTML =
    '<option value="mp4">MP4</option><option value="mkv">MKV</option>';

  elements.concurrency.innerHTML = '<option value="2">2</option>';
  elements.qualitySelect.innerHTML = '<option value="0">Default</option>';

  vi.stubGlobal("Option", function createOption(text: string) {
    const option = document.createElement("option");

    option.textContent = text;

    return option;
  });

  const controller = new AbortController();

  const dependencies: Parameters<typeof createDownloadPageControls>[0] = {
    appState: {
      manifestAnalysis: null,
      controller,
      activeTrackDownload: null,
      trackCompletedIndices: new Set(),
      userSelectedQualityForUrl: "",
      selectedQualityManifestUrl: null,
      trackRunActive: false,
      trackVideoActive: false,
      trackVideoSkipped: false,
      trackDownloadCancelled: false,
      selectedSubtitleTrack: {
        url: "https://media.example/en.vtt",
        language: "English",
        label: "English",
      },
    },
    elements,
    analyze: vi.fn(async () => {}),
    runTrackDownloads: vi.fn(async () => {}),
    startDownload: vi.fn(async () => "completed" as const),
    hasResumableTrackPlan: () => false,
    syncTrackPreferencesFromControls: vi.fn(),
    updateDownloadButtonLabel: vi.fn(),
    setStatus: vi.fn(),
    setFailure: vi.fn(),
    saveDownloadSubfolder: vi.fn(async () => {}),
    copyManifestUrl: vi.fn(async () => {}),
    updateOutputNote: vi.fn(),
  };

  const set = vi.fn(async () => {});

  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async () => ({ segmentConcurrency: 2, preferredOutput: "mp4" }),
        set,
      },
      session: { get: async () => ({}) },
    },
  });

  return { dependencies, elements, controller, set };
}

afterEach(() => vi.unstubAllGlobals());

describe("download page controls", () => {
  it("persists output format and updates subtitle guidance", async () => {
    const { dependencies, elements, set } = createControls();

    await createDownloadPageControls(dependencies);
    elements.filename.value = "Introduction.mp4";
    elements.container.value = "mkv";
    elements.container.dispatchEvent(new Event("change"));
    expect(elements.filename.value).toBe("Introduction.mkv");
    expect(elements.subtitleNote.textContent).toContain("embedded in the MKV");
    expect(set).toHaveBeenCalledWith({ preferredOutput: "mkv" });

    expect(
      dependencies.syncTrackPreferencesFromControls,
    ).toHaveBeenCalledOnce();
  });

  it("aborts an active video when skipped and cancels the entire queue when requested", async () => {
    const { dependencies, elements, controller } = createControls();

    await createDownloadPageControls(dependencies);
    elements.skipVideoButton.click();
    expect(controller.signal.aborted).toBe(false);
    dependencies.appState.trackRunActive = true;
    dependencies.appState.trackVideoActive = true;
    elements.skipVideoButton.click();
    expect(dependencies.appState.trackVideoSkipped).toBe(true);
    expect(controller.signal.aborted).toBe(true);
    elements.cancelButton.click();
    expect(dependencies.appState.trackDownloadCancelled).toBe(true);
  });

  it("clears previous selections when the manifest changes", async () => {
    const { dependencies, elements } = createControls();

    await createDownloadPageControls(dependencies);
    dependencies.appState.trackCompletedIndices.add(1);
    elements.manifestUrl.dispatchEvent(new Event("input"));
    expect(dependencies.appState.trackCompletedIndices.size).toBe(0);
    expect(elements.qualitySelect.disabled).toBe(true);
    expect(elements.downloadButton.disabled).toBe(true);
    elements.analyzeButton.click();
    elements.downloadButton.disabled = false;
    elements.downloadButton.click();
    expect(dependencies.analyze).toHaveBeenCalledOnce();
    expect(dependencies.startDownload).toHaveBeenCalledOnce();
  });
});
