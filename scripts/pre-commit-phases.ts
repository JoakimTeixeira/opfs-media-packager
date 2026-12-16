export interface PreCommitCheck {
  readonly name: string;
  readonly arguments: readonly string[];
}

export const preCommitPhases: readonly (readonly PreCommitCheck[])[] = [
  [
    { name: "format:check", arguments: [] },
    { name: "lint", arguments: [] },
    { name: "check:quality", arguments: [] },
    { name: "typecheck", arguments: [] },
    { name: "check:playwright-version", arguments: [] },
    { name: "harness:score", arguments: ["--", "--min-level", "4"] },
  ],
  [{ name: "build", arguments: [] }],
  [
    {
      name: "coverage:check",
      arguments: [
        "--",
        "--reporter=default",
        "--reporter=json",
        "--outputFile.json=reports/ci-metrics/vitest-results.json",
      ],
    },
    { name: "lint:sonar-report", arguments: [] },
  ],
  [{ name: "coverage:objectives", arguments: [] }],
  [
    { name: "test:browser", arguments: ["--", "--workers=2"] },
    { name: "sonar:analyze", arguments: [] },
  ],
  [{ name: "check:test-pyramid", arguments: [] }],
];

export async function runCheckPhase(
  checks: readonly PreCommitCheck[],
  execute: (check: PreCommitCheck) => Promise<boolean>,
  concurrency: number,
): Promise<readonly string[]> {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new RangeError("Check concurrency must be a positive integer.");
  }

  const queue = { nextIndex: 0 };
  const failures: string[] = [];

  async function runNext(): Promise<void> {
    const check = checks[queue.nextIndex];

    queue.nextIndex += 1;

    if (!check) {
      return;
    }

    const passed = await execute(check).catch(() => false);

    if (!passed) {
      failures.push(check.name);
    }

    await runNext();
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, checks.length) }, runNext),
  );

  return failures;
}
