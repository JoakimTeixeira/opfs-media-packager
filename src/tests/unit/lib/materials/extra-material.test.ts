import assert from "node:assert/strict";
import { test } from "vitest";
import {
  assignExtraMaterialOrdinals,
  buildExtraMaterialOrdinalMap,
  extraMaterialLabel,
  formatTopicAssetStem,
  normalizeExtraSourceKey,
} from "../../../../lib/materials/extra-material.ts";

test("should format extra material labels with topic sub-ordinals or unnumbered ordinals", () => {
  assert.equal(
    extraMaterialLabel("1.2 Topic title", 1, "2.4 Article"),
    "1.2.1 Material Extra - Article",
  );

  assert.equal(
    extraMaterialLabel("Intro Without Number", 2, "Slides"),
    "Material Extra 2 - Slides",
  );

  assert.equal(
    extraMaterialLabel("1.2 Topic", 3, "   "),
    "1.2.3 Material Extra",
  );
});

test("should normalize extra source keys cleanly across valid and fallback inputs", () => {
  assert.equal(normalizeExtraSourceKey(undefined), "");

  assert.equal(
    normalizeExtraSourceKey("https://Training.Example/c/post/extra?token=abc"),
    "https://training.example/c/post/extra",
  );

  assert.equal(normalizeExtraSourceKey("  Local-Ref  "), "local-ref");
});

test("should assign shared ordinals across linked videos, notes, and merged companion assets", () => {
  const postOne = "https://training.example/c/community/post-one";
  const postTwo = "https://training.example/c/community/post-two";
  const postThree = "https://training.example/c/community/post-three";

  const ordinals = assignExtraMaterialOrdinals(
    [postOne, undefined],
    [postTwo, `${postOne}?ref=note`, ""],
    [postThree, postOne],
  );

  assert.deepEqual(ordinals.videos, [1, 4]);
  assert.deepEqual(ordinals.notes, [2, 1, 5]);
  assert.equal(ordinals.bySource.get(postOne), 1);
  assert.equal(ordinals.bySource.get(postTwo), 2);
  assert.equal(ordinals.bySource.get(postThree), 3);

  const directMap = buildExtraMaterialOrdinalMap([
    postOne,
    postOne,
    "",
    postTwo,
  ]);

  assert.deepEqual(
    [...directMap.entries()],
    [
      [postOne, 1],
      [postTwo, 2],
    ],
  );
});

test("should format primary vs supplementary asset stems consistently", () => {
  const bySource = buildExtraMaterialOrdinalMap([
    "https://training.example/c/community/post-one",
  ]);

  assert.deepEqual(
    formatTopicAssetStem({
      topicTitle: "1.2 Sample Topic",
      rawName: "Deck.pdf",
      sourceUrl: "https://training.example/c/community/post-one?dl=1",
      ordinalBySource: bySource,
    }),
    {
      prefixTitle: "",
      rawName: "1.2.1 Material Extra - Deck.pdf",
    },
  );

  assert.deepEqual(
    formatTopicAssetStem({
      topicTitle: "1.2 Sample Topic",
      rawName: "Primary.pdf",
      ordinalBySource: bySource,
    }),
    {
      prefixTitle: "1.2 Sample Topic",
      rawName: "Primary.pdf",
    },
  );
});
