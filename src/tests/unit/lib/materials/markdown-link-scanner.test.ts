import assert from "node:assert/strict";
import { test } from "vitest";
import { canonicalDocumentUrlKey } from "../../../../lib/materials/topic-asset-urls.ts";
import { annotateMarkdownWithDownloadedArtifacts } from "../../../../lib/materials/topic-markdown-artifacts.ts";

test("should annotate a downloaded artifact in a nested markdown destination", () => {
  const url = "https://materials.example/slides?slide=9";
  const markdown = `[Slides do case]([${url}](${url}))\n`;

  assert.equal(
    annotateMarkdownWithDownloadedArtifacts(
      markdown,
      [{ kind: "slides", url, filename: "Slides Teste.pdf" }],
      canonicalDocumentUrlKey,
    ),
    `${markdown.trimEnd()} — Baixado como \`Slides Teste.pdf\`\n`,
  );
});

test("should leave malformed nested destinations unchanged", () => {
  for (const markdown of [
    "[Slides]([missing target])",
    "[Slides]([label](javascript:alert(1)))",
  ]) {
    assert.equal(
      annotateMarkdownWithDownloadedArtifacts(
        markdown,
        [
          {
            kind: "slides",
            url: "https://materials.example/slides",
            filename: "Slides.pdf",
          },
        ],
        canonicalDocumentUrlKey,
      ),
      `${markdown}\n\n## Arquivos baixados\n\n- Slides: \`Slides.pdf\` (baixado)\n`,
    );
  }
});
