// Verifies that every local script an extension page loads actually exists,
// so a release cannot ship with a popup that silently loads nothing.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

interface ManifestContentScript {
  readonly js?: readonly string[];
}

interface ExtensionManifest {
  readonly action?: { readonly default_popup?: string };
  readonly background?: { readonly service_worker?: string };
  readonly content_scripts?: readonly ManifestContentScript[];
}

interface BundleSourceMap {
  readonly sources: readonly string[];
}

const extensionPagePaths = [
  "src/popup.html",
  "src/index.html",
  "src/track.html",
] as const;

const manifest = JSON.parse(
  readFileSync("manifest.json", "utf8"),
) as ExtensionManifest;

const missingFileReferences: string[] = [];

const popupPath = manifest.action?.default_popup;

if (!popupPath || !existsSync(popupPath)) {
  missingFileReferences.push(
    `manifest.json -> ${popupPath ?? "missing popup"}`,
  );
}

for (const page of extensionPagePaths) {
  const html = readFileSync(page, "utf8");

  for (const match of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
    const scriptPath = match[1];

    if (scriptPath && !existsSync(resolve(dirname(page), scriptPath))) {
      missingFileReferences.push(`${page} -> ${scriptPath}`);
    }
  }

  for (const match of html.matchAll(/<link[^>]*\shref="([^"]+)"/g)) {
    const stylePath = match[1];

    if (stylePath && !existsSync(resolve(dirname(page), stylePath))) {
      missingFileReferences.push(`${page} -> ${stylePath}`);
    }
  }
}

const manifestScriptPaths = [
  manifest.background?.service_worker,
  ...(manifest.content_scripts ?? []).flatMap((entry) => entry.js ?? []),
].filter((script): script is string => Boolean(script));

for (const script of manifestScriptPaths) {
  if (!existsSync(script)) {
    missingFileReferences.push(`manifest.json -> ${script}`);
  }
}

const extensionBundleNames = [
  "app",
  "background",
  "content",
  "page-track-probe",
  "slides-capture-page",
  "track",
  "popup",
];

const bundledTestSources: string[] = [];

for (const bundle of extensionBundleNames) {
  const sourceMapPath = `dist/${bundle}.js.map`;

  const sourceMap = JSON.parse(
    readFileSync(sourceMapPath, "utf8"),
  ) as BundleSourceMap;

  for (const source of sourceMap.sources) {
    const normalizedSourcePath = source.replaceAll("\\", "/");

    if (
      /(?:^|\/)(?:tests|mocks|__mocks__|__fixtures__)(?:\/|$)/.test(
        normalizedSourcePath,
      ) ||
      /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(normalizedSourcePath)
    ) {
      bundledTestSources.push(`${sourceMapPath} -> ${source}`);
    }
  }
}

if (missingFileReferences.length > 0) {
  process.stderr.write(
    `Missing extension files:\n${missingFileReferences.join("\n")}\n`,
  );

  process.exit(1);
}

if (bundledTestSources.length > 0) {
  process.stderr.write(
    `Test sources included in extension extensionBundleNames:\n${bundledTestSources.join("\n")}\n`,
  );

  process.exit(1);
}

process.stdout.write("All extension manifestScriptPaths exist.\n");
