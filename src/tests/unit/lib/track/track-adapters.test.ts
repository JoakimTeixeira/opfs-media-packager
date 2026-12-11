import { test } from "vitest";
import assert from "node:assert/strict";
import {
  trackAdapterId,
  isApiTrackPage,
  isTrackPage,
} from "../../../../lib/track/track-adapters.ts";

test("should select the API course adapter from a secure course route", () => {
  const page = "https://training.example/courses/program/lessons/1";

  assert.equal(trackAdapterId(page), "api-track");
  assert.equal(isApiTrackPage(page), true);
  assert.equal(isTrackPage(page), true);
});

test("should select the sidebar course adapter from a lesson, overview, or post route", () => {
  for (const page of [
    "https://training.example/c/program/sections/one/lessons/two",
    "https://training.example/c/program",
    "https://training.example/c/program/",
    "https://training.example/c/events/live-session",
    "https://training.example/c/events/live-session/",
    "https://training.example/c/events/sections-overview",
  ]) {
    assert.equal(trackAdapterId(page), "sidebar-track");
    assert.equal(isApiTrackPage(page), false);
    assert.equal(isTrackPage(page), true);
  }
});

test("should reject insecure or unrelated routes from course adapters", () => {
  for (const page of [
    "http://training.example/courses/program",
    "http://training.example/c/events/live-session",
    "https://training.example/c/",
    "https://training.example/prefix/c/program",
    "https://training.example/prefix/c/events/live-session",
    "https://training.example/c/program/sections",
    "https://training.example/c/program/sections/",
    "https://training.example/c/events/live-session/extra",
    "https://training.example/c/program/sections/one",
    "https://training.example/prefix/c/program/sections/one/lessons/two",
    "https://training.example/c/program/sections/one/lessons/two/extra",
    "https://training.example/other",
    "https://[invalid",
    "not a URL",
    new URL("https://training.example/courses/program"),
    null,
  ]) {
    assert.equal(trackAdapterId(page), null);
    assert.equal(isTrackPage(page), false);
  }
});
