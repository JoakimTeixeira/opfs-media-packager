/** @type {import('@stryker-mutator/api/core').StrykerOptions} */
export default {
  // Mutation targets cover selected security, media, Track, and recovery rules.
  mutate: [
    "src/lib/security/security.ts",
    "src/lib/security/extension-messages.ts",
    "src/lib/security/page-subtitles.ts",
    "src/lib/media/media-authorization.ts",
    "src/lib/media/media-request.ts",
    "src/lib/materials/topic-pdf-recovery.ts",
    "src/lib/downloads/download-control-state.ts",
    "src/lib/track/track-adapters.ts",
    "src/lib/track/track-queue-policy.ts",
  ],
  testRunner: "vitest",
  reporters: ["clear-text", "html", "json"],
  coverageAnalysis: "perTest",
  concurrency: 8,
  logLevel: "warn",
  timeoutMS: 20000,
  thresholds: { high: 100, low: 100, break: 100 },
  tempDirName: ".stryker-tmp",
};
