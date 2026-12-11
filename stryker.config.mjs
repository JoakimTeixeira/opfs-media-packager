/** @type {import('@stryker-mutator/api/core').StrykerOptions} */
export default {
  // Mutation targets cover selected security, media, Track, and recovery rules.
  mutate: [
    "lib/security/security.ts",
    "lib/security/extension-messages.ts",
    "lib/security/page-subtitles.ts",
    "lib/media/media-authorization.ts",
    "lib/media/media-request.ts",
    "lib/materials/topic-pdf-recovery.ts",
    "lib/downloads/download-control-state.ts",
    "lib/track/track-adapters.ts",
    "lib/track/track-queue-policy.ts",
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
