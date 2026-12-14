import { describe, expect, test } from "vitest";
import {
  extractDocumentsFromPayload,
  looksLikeGenericTopicPayload,
} from "../../../page-track-probe/topic-payload.ts";

describe("page topic payload extraction", () => {
  test("should recognize lesson and post payloads with topic material fields", () => {
    expect(
      looksLikeGenericTopicPayload({ lesson: { rich_text_body: "Notes" } }),
    ).toBe(true);

    expect(
      looksLikeGenericTopicPayload({ post: { quiz: { questions: [] } } }),
    ).toBe(true);

    expect(
      looksLikeGenericTopicPayload({ lesson: { unrelated: "value" } }),
    ).toBe(false);
  });

  test("should include a quiz title and answers in the topic markdown", () => {
    const documents = extractDocumentsFromPayload(
      {
        name: "Request validation",
        quiz: {
          questions: [
            {
              statement: "Which value is safe?",
              options: [{ value: "Validated input" }],
            },
          ],
        },
      },
      "Request validation",
      "https://academy.example.test/c/course-a/sections/one/lessons/intro",
    );

    expect(documents?.markdown).toContain("Request validation");
    expect(documents?.markdown).toContain("Which value is safe?");
    expect(documents?.markdown).toContain("Validated input");
  });
});
