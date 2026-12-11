import { test } from "vitest";
import assert from "node:assert/strict";
import { downloadControlState } from "../../../../lib/downloads/download-control-state.ts";

test("should enable choices while a known manifest is merely refreshing", () => {
  assert.deepEqual(
    downloadControlState({
      busy: true,
      hasManifest: true,
      downloadActive: false,
    }),
    {
      analyzeDisabled: true,
      cancelHidden: true,
      concurrencyDisabled: false,
      downloadDisabled: true,
      filenameDisabled: false,
      outputDisabled: false,
      qualityDisabled: false,
      saveSubfolderDisabled: false,
      subfolderDisabled: false,
    },
  );
});

test("should lock every output choice and reveal cancel only for a running download", () => {
  assert.deepEqual(
    downloadControlState({
      busy: true,
      hasManifest: true,
      downloadActive: true,
    }),
    {
      analyzeDisabled: true,
      cancelHidden: false,
      concurrencyDisabled: true,
      downloadDisabled: true,
      filenameDisabled: true,
      outputDisabled: true,
      qualityDisabled: true,
      saveSubfolderDisabled: true,
      subfolderDisabled: true,
    },
  );
});

test("should prevent download and quality selection before a manifest exists", () => {
  assert.deepEqual(
    downloadControlState({
      busy: false,
      hasManifest: false,
      downloadActive: false,
    }),
    {
      analyzeDisabled: false,
      cancelHidden: true,
      concurrencyDisabled: false,
      downloadDisabled: true,
      filenameDisabled: false,
      outputDisabled: false,
      qualityDisabled: true,
      saveSubfolderDisabled: false,
      subfolderDisabled: false,
    },
  );
});

test("should enable download when an idle manifest or track resume is ready", () => {
  assert.equal(
    downloadControlState({
      busy: false,
      hasManifest: true,
      downloadActive: false,
    }).downloadDisabled,
    false,
  );

  assert.equal(
    downloadControlState({
      busy: false,
      hasManifest: false,
      downloadActive: false,
      canResumeTrack: true,
    }).downloadDisabled,
    false,
  );
});
