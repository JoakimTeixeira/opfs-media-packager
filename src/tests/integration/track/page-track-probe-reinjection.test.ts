import { test, assert } from "vitest";
import { compiledProbeScript } from "./__mocks__/page-track-probe-environment.ts";
import { createProbeSandbox } from "./__mocks__/page-track-probe-sandbox.ts";

test("should keep one fetch wrapper when the built page probe is reinjected", () => {
  const fetchFromPage = async () => new Response("{}", { status: 200 });

  const sandbox = createProbeSandbox({
    fetchImpl: fetchFromPage,
  });

  const wrappedFetch = sandbox.windowObj.fetch;

  assert.notStrictEqual(wrappedFetch, fetchFromPage);
  compiledProbeScript.runInContext(sandbox.context);
  assert.strictEqual(sandbox.windowObj.fetch, wrappedFetch);
});
