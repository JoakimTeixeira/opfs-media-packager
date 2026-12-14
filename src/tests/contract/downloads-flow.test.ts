import { repositoryRoot as root } from "../support/repository.ts";
import type { ExternalValue } from "../../lib/security/external-values.ts";
import { test, assert } from "vitest";
import { readFile } from "node:fs/promises";
import tsCompiler from "typescript";

interface ManifestContentScript {
  readonly matches: readonly string[];
  readonly js: readonly string[];
  readonly all_frames?: boolean;
  readonly world?: string;
}

interface ExtensionManifest {
  readonly permissions: readonly string[];
  readonly action: { readonly default_popup: string };
  readonly background: { readonly service_worker: string };
  readonly content_scripts: readonly ManifestContentScript[];
  readonly web_accessible_resources?: readonly ExternalValue[];
}

test("should schedule downloads without a per-download picker", async () => {
  const source = await readFile(new URL("src/app.ts", root), "utf8");

  const filenameRegistration = await readFile(
    new URL("src/background/download-filename-registration.ts", root),
    "utf8",
  );

  const browserDownload = await readFile(
    new URL("src/browser-download.ts", root),
    "utf8",
  );

  assert.match(browserDownload, /chrome\.downloads\.download/);
  assert.match(browserDownload, /saveAs: false/);
  assert.match(browserDownload, /type: "register-download-target"/);
  assert.match(browserDownload, /type: "release-download-target"/);
  assert.match(filenameRegistration, /onDeterminingFilename/);

  assert.match(
    browserDownload,
    /downloadRelativePath\(\s*currentSubfolder\(\),\s*outputName,?\s*\)/,
  );

  assert.notMatch(source, /showDirectoryPicker/);
  assert.notMatch(source, /showSaveFilePicker/);
  const popup = await readFile(new URL("src/popup.ts", root), "utf8");

  assert.notMatch(popup, /chrome:\/\/settings\/downloads/);
});

test("should request faststart and keep the download tab active during remux", async () => {
  const remuxArguments = await readFile(
    new URL("src/app/remux-arguments.ts", root),
    "utf8",
  );

  const browserDownload = await readFile(
    new URL("src/browser-download.ts", root),
    "utf8",
  );

  assert.match(remuxArguments, /"-movflags",\s*"\+faststart"/);
  assert.match(browserDownload, /type: "set-download-tab-keepalive"/);
});

test("should ship bundled popup, downloader, and track scripts with no bare module imports", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("manifest.json", root), "utf8"),
  ) as ExtensionManifest;

  const popupHtml = await readFile(new URL("src/popup.html", root), "utf8");
  const indexHtml = await readFile(new URL("src/index.html", root), "utf8");
  const trackHtml = await readFile(new URL("src/track.html", root), "utf8");

  assert.strictEqual(manifest.action.default_popup, "src/popup.html");
  assert.strictEqual(manifest.background.service_worker, "dist/background.js");
  assert.deepStrictEqual(manifest.content_scripts[0]?.js, ["dist/content.js"]);

  assert.deepStrictEqual(manifest.content_scripts[1]?.js, [
    "dist/page-track-probe.js",
  ]);

  assert.match(popupHtml, /src="\.\.\/dist\/popup\.js"/);
  assert.match(indexHtml, /src="\.\.\/dist\/app\.js"/);
  assert.match(trackHtml, /src="\.\.\/dist\/track\.js"/);

  const scripts = [
    manifest.background.service_worker,
    ...manifest.content_scripts.flatMap((entry) => entry.js),
    "dist/popup.js",
    "dist/app.js",
    "dist/track.js",
  ];

  for (const script of scripts) {
    const bundle = await readFile(new URL(script, root), "utf8");
    const imports = tsCompiler.preProcessFile(bundle, true, true).importedFiles;

    assert.ok(bundle.trim(), `Empty extension script: ${script}`);

    assert.deepStrictEqual(
      imports.map((reference) => reference.fileName),
      [],
      `Unbundled imports in ${script}`,
    );
  }
});

test("should declare the permissions and frame scope used by Track scans and downloads", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("manifest.json", root), "utf8"),
  ) as ExtensionManifest;

  assert.ok(manifest.permissions.includes("downloads"));
  assert.ok(!manifest.permissions.includes("contentSettings"));
  assert.ok(manifest.permissions.includes("scripting"));
  assert.ok(manifest.permissions.includes("alarms"));
  assert.ok(manifest.content_scripts[0]?.all_frames);
  assert.ok(manifest.content_scripts[1]?.all_frames);
  assert.strictEqual(manifest.content_scripts[1]?.world, "MAIN");

  assert.ok(
    manifest.content_scripts[1]?.matches.includes("https://*/courses/*"),
  );

  assert.strictEqual(manifest.web_accessible_resources, undefined);
});
