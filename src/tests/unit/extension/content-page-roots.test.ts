// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { firstNonEmptyHeading } from "../../../content/page-roots.ts";

test("should skip back-navigation headings in English and Portuguese", () => {
  document.body.innerHTML = `
    <h1>Voltar para a trilha</h1>
    <h1>Back to course</h1>
    <h1>Request validation</h1>
  `;

  expect(firstNonEmptyHeading(document, ["h1"])).toBe("Request validation");
});

test("should skip standalone back-navigation labels", () => {
  document.body.innerHTML = "<h1>Voltar</h1><h1>Back</h1>";

  expect(firstNonEmptyHeading(document, ["h1"])).toBe("");
});
