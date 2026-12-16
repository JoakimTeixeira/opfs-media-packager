import {
  parseHlsManifest,
  type MasterManifestAnalysis,
} from "../hls-parser.ts";
import { safeMediaUrl } from "../lib/security/security.ts";
import type { VideoQualityOption } from "../lib/media/hls-master.ts";

const QUALITY_DIRECTORY_SEGMENT_OFFSET = -2;

interface ManifestAnalysisState {
  manifestAnalysis: MasterManifestAnalysis | null;
  controller: AbortController | null;
  selectedQualityManifestUrl: string | null;
}

interface ManifestAnalysisDependencies {
  readonly appState: ManifestAnalysisState;
  readonly manifestUrl: HTMLInputElement;
  readonly qualitySelect: HTMLSelectElement;
  readonly fetchText: (url: string, signal: AbortSignal) => Promise<string>;
  readonly setBusy: (busy: boolean, downloadActive?: boolean) => void;
  readonly setStatus: (message: string, details?: string) => void;
}

function suppliedQualityChoices(
  qualityOptions: readonly VideoQualityOption[],
): MasterManifestAnalysis {
  return {
    type: "master",
    qualityOptions: qualityOptions.map(({ url, label, audioUri }) => ({
      uri: url,
      label,
      bandwidth: 0,
      codecs: "",
      ...(audioUri ? { audioUri } : {}),
    })),
  };
}

export function createManifestAnalysisService({
  appState,
  manifestUrl,
  qualitySelect,
  fetchText,
  setBusy,
  setStatus,
}: ManifestAnalysisDependencies) {
  async function inspect(
    url: string,
    signal: AbortSignal,
  ): Promise<MasterManifestAnalysis> {
    const manifest = parseHlsManifest(await fetchText(url, signal), url);

    if (manifest.type === "master") {
      return manifest;
    }

    const pathSegment =
      new URL(url).pathname.split("/").at(QUALITY_DIRECTORY_SEGMENT_OFFSET) ||
      "";

    const qualityHeight = /^(\d{3,4})p$/i.exec(pathSegment);

    if (!qualityHeight) {
      throw new Error(
        "No selectable video qualities were found. Use the stream's master manifest.",
      );
    }

    return {
      type: "master",
      qualityOptions: [
        { uri: url, label: `${qualityHeight[1]}p`, bandwidth: 0, codecs: "" },
      ],
    };
  }

  async function analyze(): Promise<void> {
    const url = manifestUrl.value.trim();

    if (!url) {
      throw new Error("Paste an M3U8 URL first.");
    }

    if (!safeMediaUrl(url)) {
      throw new Error(
        "Use a remote HTTP(S) manifest URL; local network, credential-bearing, and malformed URLs are blocked.",
      );
    }

    const controller = new AbortController();

    appState.controller = controller;
    setBusy(true);
    setStatus("Reading manifest…");

    try {
      applyQualityChoices(await inspect(url, controller.signal));
    } finally {
      appState.controller = null;
      setBusy(false);
    }
  }

  function applyQualityChoices(analysis: MasterManifestAnalysis): void {
    appState.manifestAnalysis = analysis;
    qualitySelect.replaceChildren();

    for (const [
      index,
      qualityOption,
    ] of appState.manifestAnalysis.qualityOptions.entries()) {
      const option = document.createElement("option");

      option.value = String(index);
      option.textContent = qualityOption.label;
      qualitySelect.append(option);
    }

    const selectedIndex = appState.manifestAnalysis.qualityOptions.findIndex(
      (qualityOption) =>
        qualityOption.uri === appState.selectedQualityManifestUrl,
    );

    qualitySelect.value = String(Math.max(0, selectedIndex));
    qualitySelect.disabled = false;

    setStatus(
      "Ready to download",
      `${appState.manifestAnalysis.qualityOptions.length} quality option${appState.manifestAnalysis.qualityOptions.length === 1 ? "" : "s"} available.`,
    );
  }

  return Object.freeze({
    analyze,
    applyQualityChoices,
    suppliedQualityChoices,
  });
}
