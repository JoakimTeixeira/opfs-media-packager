import { assert, test } from "vitest";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkRepositoryUbiquitousLanguage,
  findUbiquitousLanguageViolations,
} from "../../../scripts/check-ubiquitous-language.ts";

const repositoryRoot = resolve(
  fileURLToPath(new URL("../../..", import.meta.url)),
);

test("should pass ubiquitous-language validation across the current repository", () => {
  assert.deepStrictEqual(checkRepositoryUbiquitousLanguage(repositoryRoot), []);
});

test("should flag legacy domain terms in docs, HTML, identifiers, and production UI strings", () => {
  const legacyPlaylistProse = `Download a ${["play", "list"].join("")} from this screen.`;
  const legacyItemProse = `Open one ${["les", "son"].join("")} in this module.`;
  const legacyCodeName = ["Api", "Lesson"].join("");
  const legacyHlsType = ["Master", "Playlist", "Analysis"].join("");

  assert.strictEqual(
    findUbiquitousLanguageViolations("README.md", legacyPlaylistProse).length,
    1,
  );

  assert.strictEqual(
    findUbiquitousLanguageViolations("docs/architecture.md", legacyItemProse)
      .length,
    1,
  );

  assert.strictEqual(
    findUbiquitousLanguageViolations(
      "src/popup.html",
      `<button title="Clear ${["play", "list"].join("")} items">Clear</button>`,
    ).length,
    1,
  );

  assert.strictEqual(
    findUbiquitousLanguageViolations(
      "src/tests/integration/track/sample.test.ts",
      `interface ${legacyCodeName} { readonly id: string; }`,
    ).length,
    1,
  );

  assert.strictEqual(
    findUbiquitousLanguageViolations(
      "src/app.ts",
      `type Example = ${legacyHlsType};\nfunction isOther${["Cou", "rse"].join("")}Url() {}\nsetStatus("Reading ${["play", "list"].join("")}");`,
    ).length,
    3,
  );
});

test("should allow documented external routes, API fields, remote playlist.m3u8 filenames, and changelog entries", () => {
  assert.deepStrictEqual(
    findUbiquitousLanguageViolations(
      "docs/decisions.md",
      'trackAdapterId("https://media.example/c/topic/sections/1/lessons/2");\ntrackAdapterId("/courses/intro");\nfilename === "playlist.m3u8";',
    ),
    [],
  );

  assert.deepStrictEqual(
    findUbiquitousLanguageViolations(
      "src/page-track-probe.ts",
      'const typeKey = "lessonType";\nconst endpoint = "/internal_api/courses/1/lessons/2/files";\nconst fallback = `${base}/playlist.m3u8`;',
    ),
    [],
  );

  assert.deepStrictEqual(
    findUbiquitousLanguageViolations(
      "docs/CHANGELOG.md",
      "Fixed a bug when resuming a historical item.",
    ),
    [],
  );
});
