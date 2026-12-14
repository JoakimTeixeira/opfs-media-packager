import { expect, test } from "vitest";
import {
  buildFfmpegRemuxArgs,
  buildInputArgs,
} from "../../../app/remux-arguments.ts";

test("should pass a single MP4 part directly to FFmpeg", () => {
  expect(buildInputArgs(["part-000001.mp4"], "segments.txt")).toEqual({
    args: ["-i", "part-000001.mp4"],
    needsConcat: false,
  });
});

test("should use a safe concat manifest for multiple video parts", () => {
  expect(
    buildInputArgs(["part-000001.ts", "part-000002.ts"], "segments.txt"),
  ).toEqual({
    args: [
      "-f",
      "concat",
      "-safe",
      "0",
      "-fflags",
      "+genpts",
      "-i",
      "segments.txt",
    ],
    needsConcat: true,
  });
});

test("should map independent audio and embedded subtitles to their inputs", () => {
  expect(
    buildFfmpegRemuxArgs(
      "output.mp4",
      "mp4",
      "WEBVTT",
      ["-i", "segments.txt"],
      ["-i", "audio-segments.txt"],
    ),
  ).toEqual([
    "-i",
    "segments.txt",
    "-i",
    "audio-segments.txt",
    "-i",
    "subtitle.vtt",
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-map",
    "2:0",
    "-c:v",
    "copy",
    "-c:a",
    "copy",
    "-c:s",
    "webvtt",
    "-disposition:s:0",
    "default",
    "-avoid_negative_ts",
    "make_zero",
    "-movflags",
    "+faststart",
    "output.mp4",
  ]);
});
