// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { subtitleTracksFromRecord } from "../../../page-track-probe/subtitle-records.ts";

describe("page subtitle record extraction", () => {
  test("should retain declared caption tracks and transcript records", () => {
    expect(
      subtitleTracksFromRecord({
        kind: "captions",
        webvtt_file_url: "https://captions.example.test/topic.vtt",
        language: "en",
        media_transcript_id: 42,
      }),
    ).toEqual([
      {
        url: "https://captions.example.test/topic.vtt",
        language: "en",
        label: "",
      },
      {
        url: `${location.origin}/media_transcripts/42.vtt`,
        language: "en",
        label: "",
      },
    ]);
  });

  test("should ignore metadata tracks and disabled records without a URL", () => {
    expect(
      subtitleTracksFromRecord({ kind: "metadata", url: "captions.vtt" }),
    ).toEqual([]);

    expect(
      subtitleTracksFromRecord({ kind: "subtitles", enabled: false }),
    ).toEqual([]);
  });
});
