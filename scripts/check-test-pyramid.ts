import { readFile } from "node:fs/promises";
import process from "node:process";
import { checkTestPyramid, readTestPyramidCounts } from "./test-pyramid.ts";

const [vitestPath, playwrightPath] = process.argv.slice(2);

if (!vitestPath || !playwrightPath) {
  throw new Error("Provide the Vitest and Playwright JSON report paths.");
}

const [vitest, playwright] = await Promise.all(
  [vitestPath, playwrightPath].map(
    async (file) => JSON.parse(await readFile(file, "utf8")) as unknown,
  ),
);

const counts = readTestPyramidCounts(vitest, playwright);
const failures = checkTestPyramid(counts);

process.stdout.write(
  `[test pyramid] Passed test cases: ${JSON.stringify(counts)}\n`,
);

for (const failure of failures) {
  process.stderr.write(`[test pyramid] ${failure}\n`);
}

if (failures.length) {
  process.exitCode = 1;
}
