import { exportToSvg } from "@excalidraw/excalidraw";

/** Renders the shared scene using the bundled Excalidraw exporter. */
export async function renderScene(scene: unknown): Promise<string> {
  const input = scene as {
    readonly elements: Parameters<typeof exportToSvg>[0]["elements"];
    readonly appState: Parameters<typeof exportToSvg>[0]["appState"];
    readonly files: Parameters<typeof exportToSvg>[0]["files"];
  };

  const svg = await exportToSvg({
    elements: input.elements,
    appState: { ...input.appState, exportEmbedScene: false },
    files: input.files,
  });

  return new XMLSerializer().serializeToString(svg);
}
